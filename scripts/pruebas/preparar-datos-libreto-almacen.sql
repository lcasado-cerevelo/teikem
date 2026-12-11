-- =====================================================================================================================
-- preparar-datos-libreto-almacen.sql
-- Usuarios de prueba del libreto docs/pruebas/libreto-almacen-depot.md, en la compañía «Advance Depot».
--
-- ¡SOLO EN DESARROLLO O EN TEST! NUNCA EN PRODUCCIÓN.
--   Crea cuatro usuarios teikem+prueba-depot-<papel>@cerevelo.com con la contraseña genérica y el PIN genérico que
--   están escritos en el libreto (sección 1.1).
--
-- Orden de uso (lo corre el dueño), sobre la misma base que el libreto de Solutions:
--   1. Restaurar la base de PRODUCCIÓN sobre la base de pruebas (la local de desarrollo o la de TEST).
--   2. Correr db-update en esa base.
--   3. Correr este script (en desarrollo):
--        sqlcmd -S "localhost,1433" -E -C -f 65001 -b -d Teikem -i scripts\pruebas\preparar-datos-libreto-almacen.sql
--      (en otro servidor: su nombre en -S, el nombre de la base en -d, y -U <usuario> en vez de -E si no es Windows)
--   4. Reiniciar el API (o esperar 5 minutos): los permisos se guardan en memoria.
--
-- No depende de preparar-datos-libreto.sql (el de Solutions) ni lo estorba: se pueden correr los dos, en cualquier orden.
-- Este NO cambia los correos de los clientes: eso lo hace el de Solutions, para TODAS las compañías.
--
-- Idempotente: se puede correr las veces que haga falta; no duplica. Cada corrida RESTABLECE la contraseña, el PIN, el
-- rol y los permisos de los cuatro usuarios teikem+prueba-depot-* y de los dos roles PRUEBA (solo de esos). Una transacción.
--
-- Qué hace, en la compañía «Advance Depot» (se busca por nombre):
--   A. Roles «PRUEBA Supervisor de almacén» (los de la plantilla WarehouseOperator MÁS los de la columna «Supervisor» de la
--      sección 1.2 del libreto) y
--      «PRUEBA Operador de almacén» (los de la plantilla WarehouseOperator MENOS warehouse.manage y exitnotice.create:
--      la columna «Operador (esta prueba)»). Los roles reales de la compañía no se tocan.
--   B. Cuatro usuarios, sin MFA, activos, miembros solo de Advance Depot: Administrador (rol TenantAdmin de la compañía),
--      Supervisor, Operador 1 y Operador 2.
--   C. PIN del aparato para Supervisor, Operador 1 y Operador 2.
--   D. Informe: usuarios, permisos, almacén, módulo, cliente y producto de la prueba.
--   P. Posiciones vacías PRUEBA-B2 y PRUEBA-B3 (y PRUEBA-Q1 de cuarentena si el almacén no tiene) para los libretos 13 a 19.
-- No crea productos, clientes, almacén, aparatos ni existencias.
-- =====================================================================================================================
SET NOCOUNT ON;
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET ANSI_WARNINGS ON;
SET ANSI_PADDING ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET ARITHABORT ON;

IF OBJECT_ID(N'dbo.AspNetUsers') IS NULL OR OBJECT_ID(N'dbo.Tenant') IS NULL OR OBJECT_ID(N'dbo.UserPin') IS NULL
BEGIN
    RAISERROR(N'ALTO: esta base no parece una base de Teikem al día (faltan tablas). Corra db-update antes. No se tocó nada.', 16, 1);
    SET NOEXEC ON;
END
GO

BEGIN TRY
BEGIN TRAN;

DECLARE @Ahora DATETIME2 = SYSUTCDATETIME();
DECLARE @n INT, @msg NVARCHAR(2000);

-- ---------------------------------------------------------------------------------------------------------------------
-- 0. Compañía y catálogos (siempre por código, nunca por id)
-- ---------------------------------------------------------------------------------------------------------------------
DECLARE @TenantId INT;
SELECT @n = COUNT(*) FROM dbo.Tenant WHERE Name = N'Advance Depot';
IF @n <> 1 THROW 52001, N'No encuentro UNA compañía llamada «Advance Depot» (hay cero o más de una). No se tocó nada.', 1;
SELECT @TenantId = TenantId FROM dbo.Tenant WHERE Name = N'Advance Depot';

DECLARE @KindInternal INT = (SELECT TOP 1 LookupCodeId FROM dbo.LookupCode WHERE Entity = N'UserKind' AND InternalCode = N'INTERNAL' AND TenantId IS NULL);
DECLARE @MemberActive INT = (SELECT TOP 1 StatusCodeId FROM dbo.StatusCode WHERE Entity = N'MembershipStatus' AND InternalCode = N'ACTIVE');
IF @KindInternal IS NULL OR @MemberActive IS NULL
    THROW 52002, N'Falta algún valor de catálogo (UserKind INTERNAL, MembershipStatus ACTIVE). Corra db-update antes. No se tocó nada.', 1;

-- Contraseña y PIN genéricos de los usuarios de prueba (los del libreto, sección 1.1). Hash de ASP.NET Identity V3
-- (PBKDF2-HMAC-SHA512, 600 000 vueltas: el mismo PasswordHasher del sistema; el PIN se guarda con el mismo).
DECLARE @HashGenerico NVARCHAR(200) = N'AQAAAAIACSfAAAAAEPtNDwGiq+bS9hT3V/yP7QOjM/OvFwz9V8DDOJpA0SVKasiPauAZQ/x9UhGvcHNDvA==';
DECLARE @HashPin      NVARCHAR(200) = N'AQAAAAIACSfAAAAAEJwvoqDlpKS3DjqpjchwIWXdFh/sSSkY9eh6PBYo5Eu3wHMdZ4YtrZfQcmp8AJ0dUA==';

CREATE TABLE #Usuarios (
    Orden INT NOT NULL, Papel NVARCHAR(30) COLLATE DATABASE_DEFAULT NOT NULL PRIMARY KEY,
    Email NVARCHAR(256) COLLATE DATABASE_DEFAULT NOT NULL, FullName NVARCHAR(150) COLLATE DATABASE_DEFAULT NOT NULL,
    RoleName NVARCHAR(160) COLLATE DATABASE_DEFAULT NOT NULL, ConPin BIT NOT NULL,
    UserId INT NULL, RoleId INT NULL, Creado BIT NOT NULL DEFAULT 0);
INSERT #Usuarios (Orden, Papel, Email, FullName, RoleName, ConPin) VALUES
 (1, N'admin',      N'teikem+prueba-depot-admin@cerevelo.com',      N'PRUEBA Administrador Depot',   N'TenantAdmin',                  0),
 (2, N'supervisor', N'teikem+prueba-depot-supervisor@cerevelo.com', N'PRUEBA Supervisor de almacén', N'PRUEBA Supervisor de almacén', 1),
 (3, N'operador1',  N'teikem+prueba-depot-operador1@cerevelo.com',  N'PRUEBA Operador 1',            N'PRUEBA Operador de almacén',   1),
 (4, N'operador2',  N'teikem+prueba-depot-operador2@cerevelo.com',  N'PRUEBA Operador 2',            N'PRUEBA Operador de almacén',   1);

-- ---------------------------------------------------------------------------------------------------------------------
-- A. Roles
-- ---------------------------------------------------------------------------------------------------------------------
IF NOT EXISTS (SELECT 1 FROM dbo.Role WHERE TenantId = @TenantId AND Name = N'TenantAdmin' AND IsActive = 1)
    THROW 52003, N'Advance Depot no tiene el rol TenantAdmin activo. Revíselo a mano. No se tocó nada.', 1;
DECLARE @TplOperador INT = (SELECT RoleId FROM dbo.Role WHERE TenantId IS NULL AND Name = N'WarehouseOperator');
IF @TplOperador IS NULL
    THROW 52004, N'No existe la plantilla del rol WarehouseOperator. Corra db-update antes. No se tocó nada.', 1;

-- Permisos de cada rol PRUEBA. Supervisor: los ✔ de la columna «Supervisor» de las dos tablas de la sección 1.2.
CREATE TABLE #RolPerm (RoleName NVARCHAR(160) COLLATE DATABASE_DEFAULT NOT NULL, Code NVARCHAR(160) COLLATE DATABASE_DEFAULT NOT NULL, PRIMARY KEY (RoleName, Code));
INSERT #RolPerm (RoleName, Code)
SELECT N'PRUEBA Supervisor de almacén', v.Code FROM (VALUES
 (N'inventory.view'), (N'warehouse.receive'), (N'warehouse.pick'), (N'warehouse.issue'), (N'warehouse.manage'), (N'exitnotice.create'),
 (N'warehouse.app.viewall'), (N'warehouse.app.reassign'), (N'orders.create'), (N'orders.view'), (N'orders.cancel'),
 (N'warehouse.count'), (N'warehouse.count.capture'), (N'warehouse.damage'), (N'warehouse.transfer'), (N'warehouse.crossdock'),
 (N'inventory.adjust'), (N'inventory.manage'), (N'warehouse.adjust'), (N'sales.view'), (N'sales.backorder'),
 (N'locations.read')) v (Code);   -- locations.read: la lista «Del directorio» al empacar (libreto 11)
IF EXISTS (SELECT 1 FROM #RolPerm x WHERE NOT EXISTS (SELECT 1 FROM dbo.Permission p WHERE p.Code = x.Code))
BEGIN
    SELECT @msg = N'Faltan permisos en la base (corra db-update antes): ' + STRING_AGG(x.Code, N', ')
      FROM #RolPerm x WHERE NOT EXISTS (SELECT 1 FROM dbo.Permission p WHERE p.Code = x.Code);
    THROW 52005, @msg, 1;
END
-- Operador: la plantilla tal como viene, menos lo que este libreto le quita.
INSERT #RolPerm (RoleName, Code)
SELECT N'PRUEBA Operador de almacén', p.Code
  FROM dbo.RolePermission rp JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId
 WHERE rp.RoleId = @TplOperador AND p.Code NOT IN (N'warehouse.manage', N'exitnotice.create', N'warehouse.app.viewall', N'warehouse.app.reassign');

-- Supervisor: además, todo lo que trae la plantilla del operador (ver pantallas, Pulso, mensajes…), para que no vea menos que él.
INSERT #RolPerm (RoleName, Code)
SELECT N'PRUEBA Supervisor de almacén', p.Code
  FROM dbo.RolePermission rp JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId
 WHERE rp.RoleId = @TplOperador
   AND NOT EXISTS (SELECT 1 FROM #RolPerm x WHERE x.RoleName = N'PRUEBA Supervisor de almacén' AND x.Code = p.Code);

DECLARE @RolesPrueba TABLE (RoleName NVARCHAR(160), Es NVARCHAR(200), En NVARCHAR(200));
INSERT @RolesPrueba VALUES
 (N'PRUEBA Supervisor de almacén', N'Rol de pruebas: supervisor de almacén del libreto',                 N'Test role: warehouse supervisor of the test script'),
 (N'PRUEBA Operador de almacén',   N'Rol de pruebas: operador de almacén sin asignar ni avisos de salida', N'Test role: warehouse operator without assigning or exit notices');
INSERT dbo.Role (TenantId, Name, DescriptionJson, IsSystem, IsActive)
SELECT @TenantId, rp.RoleName, N'{"es":"' + rp.Es + N'","en":"' + rp.En + N'"}', 0, 1 FROM @RolesPrueba rp
 WHERE NOT EXISTS (SELECT 1 FROM dbo.Role r WHERE r.TenantId = @TenantId AND r.Name = rp.RoleName);
DECLARE @RolesCreados INT = @@ROWCOUNT;
UPDATE r SET IsActive = 1 FROM dbo.Role r JOIN @RolesPrueba rp ON rp.RoleName = r.Name WHERE r.TenantId = @TenantId AND r.IsActive = 0;
UPDATE u SET RoleId = r.RoleId FROM #Usuarios u JOIN dbo.Role r ON r.TenantId = @TenantId AND r.Name = u.RoleName;

-- Los permisos de los dos roles PRUEBA quedan EXACTAMENTE los de #RolPerm (son roles de este script).
DELETE x FROM dbo.RolePermission x JOIN dbo.Role r ON r.RoleId = x.RoleId JOIN @RolesPrueba rp ON rp.RoleName = r.Name
 WHERE r.TenantId = @TenantId
   AND NOT EXISTS (SELECT 1 FROM #RolPerm q JOIN dbo.Permission p ON p.Code = q.Code WHERE q.RoleName = r.Name AND p.PermissionId = x.PermissionId);
INSERT dbo.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId FROM dbo.Role r JOIN #RolPerm q ON q.RoleName = r.Name JOIN dbo.Permission p ON p.Code = q.Code
 WHERE r.TenantId = @TenantId AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = p.PermissionId);

-- ---------------------------------------------------------------------------------------------------------------------
-- B. Usuarios de prueba (solo teikem+prueba-depot-*)
-- ---------------------------------------------------------------------------------------------------------------------
IF EXISTS (SELECT 1 FROM #Usuarios u JOIN dbo.AspNetUsers a ON a.NormalizedEmail = UPPER(u.Email) OR a.NormalizedUserName = UPPER(u.Email)
            WHERE ISNULL(a.UserKindLookupId, @KindInternal) <> @KindInternal)
    THROW 52006, N'Uno de los correos teikem+prueba-depot-* ya existe como usuario de portal, de servicio o chofer. Revíselo a mano. No se tocó nada.', 1;

INSERT dbo.AspNetUsers (UserName, NormalizedUserName, Email, NormalizedEmail, EmailConfirmed, PasswordHash, SecurityStamp, ConcurrencyStamp,
                        PhoneNumberConfirmed, TwoFactorEnabled, LockoutEnabled, AccessFailedCount, FullName, DefaultTenantId, UserKindLookupId,
                        IsActive, CreatedAtUtc, IsPlatformAdmin, OnboardingRequired, MustChangePassword, EmailVerifiedUtc, LockoutLevel)
SELECT u.Email, UPPER(u.Email), u.Email, UPPER(u.Email), 1, @HashGenerico, UPPER(REPLACE(CAST(NEWID() AS NVARCHAR(36)), N'-', N'')), CAST(NEWID() AS NVARCHAR(36)),
       0, 0, 1, 0, u.FullName, @TenantId, @KindInternal, 1, @Ahora, 0, 0, 0, @Ahora, 0
  FROM #Usuarios u
 WHERE NOT EXISTS (SELECT 1 FROM dbo.AspNetUsers a WHERE a.NormalizedEmail = UPPER(u.Email) OR a.NormalizedUserName = UPPER(u.Email));
UPDATE u SET UserId = a.Id, Creado = CASE WHEN a.CreatedAtUtc = @Ahora THEN 1 ELSE 0 END
  FROM #Usuarios u JOIN dbo.AspNetUsers a ON a.NormalizedEmail = UPPER(u.Email);

-- Cada corrida los deja igual: contraseña genérica, activos, sin bloqueo, sin primer ingreso, sin cambio de contraseña, sin MFA.
UPDATE a SET UserName = u.Email, NormalizedUserName = UPPER(u.Email), Email = u.Email, NormalizedEmail = UPPER(u.Email),
             FullName = u.FullName, EmailConfirmed = 1, EmailVerifiedUtc = ISNULL(a.EmailVerifiedUtc, @Ahora),
             PasswordHash = @HashGenerico, PreviousPasswordHash = NULL, TempPasswordExpiresUtc = NULL,
             PreviousOnboardingRequired = NULL, PreviousMustChangePassword = NULL,
             SecurityStamp = CASE WHEN ISNULL(a.PasswordHash, N'') = @HashGenerico THEN a.SecurityStamp ELSE UPPER(REPLACE(CAST(NEWID() AS NVARCHAR(36)), N'-', N'')) END,
             TwoFactorEnabled = 0, LockoutEnabled = 1, LockoutEnd = NULL, AccessFailedCount = 0, LockoutLevel = 0, LockoutLevelAtUtc = NULL,
             IsActive = 1, IsPlatformAdmin = 0, OnboardingRequired = 0, MustChangePassword = 0,
             DefaultTenantId = @TenantId, UserKindLookupId = @KindInternal
  FROM dbo.AspNetUsers a JOIN #Usuarios u ON u.UserId = a.Id;
UPDATE f SET IsActive = 0 FROM dbo.UserMfaFactor f JOIN #Usuarios u ON u.UserId = f.UserId WHERE f.IsActive = 1;   -- sin segundo paso

-- Membresía: solo Advance Depot, activa, sin MFA individual
INSERT dbo.UserTenant (UserId, TenantId, IsDefault, StatusCodeId, JoinedAtUtc, MfaRequired)
SELECT u.UserId, @TenantId, 1, @MemberActive, @Ahora, 0 FROM #Usuarios u
 WHERE NOT EXISTS (SELECT 1 FROM dbo.UserTenant ut WHERE ut.UserId = u.UserId AND ut.TenantId = @TenantId);
UPDATE ut SET StatusCodeId = @MemberActive, MfaRequired = 0, IsDefault = 1
  FROM dbo.UserTenant ut JOIN #Usuarios u ON u.UserId = ut.UserId WHERE ut.TenantId = @TenantId;

-- Rol: exactamente uno. Sin permisos extra.
DELETE ur FROM dbo.UserRole ur JOIN #Usuarios u ON u.UserId = ur.UserId WHERE ur.TenantId = @TenantId AND ur.RoleId <> u.RoleId;
INSERT dbo.UserRole (UserId, RoleId, TenantId, GrantedAtUtc)
SELECT u.UserId, u.RoleId, @TenantId, @Ahora FROM #Usuarios u
 WHERE NOT EXISTS (SELECT 1 FROM dbo.UserRole ur WHERE ur.UserId = u.UserId AND ur.RoleId = u.RoleId AND ur.TenantId = @TenantId);
DELETE up FROM dbo.UserPermission up JOIN #Usuarios u ON u.UserId = up.UserId WHERE up.TenantId = @TenantId;

-- ---------------------------------------------------------------------------------------------------------------------
-- C. PIN del aparato (Supervisor, Operador 1 y Operador 2): el PIN genérico, sin intentos fallidos ni bloqueo.
-- ---------------------------------------------------------------------------------------------------------------------
UPDATE p SET PinHash = @HashPin, FailedCount = 0, LockedUntilUtc = NULL, UpdatedAtUtc = @Ahora
  FROM dbo.UserPin p JOIN #Usuarios u ON u.UserId = p.UserId WHERE p.TenantId = @TenantId AND u.ConPin = 1;
INSERT dbo.UserPin (TenantId, UserId, PinHash, FailedCount, LockedUntilUtc, UpdatedAtUtc, UpdatedBy)
SELECT @TenantId, u.UserId, @HashPin, 0, NULL, @Ahora, NULL FROM #Usuarios u
 WHERE u.ConPin = 1 AND NOT EXISTS (SELECT 1 FROM dbo.UserPin p WHERE p.TenantId = @TenantId AND p.UserId = u.UserId);

-- ---------------------------------------------------------------------------------------------------------------------
-- T. Tarifa de envío para poder EMPACAR (el empaque crea un envío y lo cotiza con el contrato vigente del cliente).
--    A cada cliente de la prueba que no tenga un contrato vigente hoy se le crea el contrato «PRUEBA-TARIFA-<id>», activo,
--    con una tarifa fija de $10.00 por envío para servicio STANDARD y paquete BOX (los predeterminados). Sin ella, empacar
--    responde «No hay tarifa vigente para STANDARD/BOX…». Si el cliente ya tiene contrato vigente, no se toca.
-- ---------------------------------------------------------------------------------------------------------------------
DECLARE @CtActivo INT = (SELECT TOP 1 StatusCodeId FROM dbo.StatusCode WHERE Entity = N'ContractStatus' AND InternalCode = N'ACTIVE');
DECLARE @RcBase   INT = (SELECT TOP 1 LookupCodeId FROM dbo.LookupCode WHERE Entity = N'RateComponentType' AND InternalCode = N'BASE_FREIGHT' AND TenantId IS NULL);
DECLARE @RbEnvio  INT = (SELECT TOP 1 LookupCodeId FROM dbo.LookupCode WHERE Entity = N'RateBasis' AND InternalCode = N'PER_SHIPMENT' AND TenantId IS NULL);
DECLARE @PmFijo   INT = (SELECT TOP 1 LookupCodeId FROM dbo.LookupCode WHERE Entity = N'PricingMode' AND InternalCode = N'FIXED' AND TenantId IS NULL);
DECLARE @StStd    INT = (SELECT TOP 1 LookupCodeId FROM dbo.LookupCode WHERE Entity = N'ServiceType' AND InternalCode = N'STANDARD' AND TenantId IS NULL);
DECLARE @PtBox    INT = (SELECT TOP 1 LookupCodeId FROM dbo.LookupCode WHERE Entity = N'PackageType' AND InternalCode = N'BOX' AND TenantId IS NULL);
IF @CtActivo IS NULL OR @RcBase IS NULL OR @RbEnvio IS NULL OR @PmFijo IS NULL OR @StStd IS NULL OR @PtBox IS NULL
    THROW 52020, N'Falta algún valor de catálogo para la tarifa de prueba (ContractStatus ACTIVE, BASE_FREIGHT, PER_SHIPMENT, FIXED, STANDARD, BOX). Corra db-update antes. No se tocó nada.', 1;
DECLARE @HoyTarifa DATE = CAST(@Ahora AS DATE), @DesdeTarifa DATE = DATEFROMPARTS(YEAR(@Ahora), 1, 1);
INSERT dbo.Contract (TenantId, ClientId, ContractNumber, Title, StartDate, EndDate, StatusCodeId, AutoRenew, IsActive, BillPerService)
SELECT @TenantId, c.ClientId, N'PRUEBA-TARIFA-' + CAST(c.ClientId AS NVARCHAR(12)), N'PRUEBA: tarifa para empacar', @DesdeTarifa, NULL, @CtActivo, 0, 1, 1
  FROM dbo.Client c
 WHERE c.TenantId = @TenantId AND c.IsActive = 1 AND c.Name = N'AxisCare'
   AND NOT EXISTS (SELECT 1 FROM dbo.Contract k WHERE k.TenantId = @TenantId AND k.ClientId = c.ClientId AND k.IsActive = 1 AND k.StatusCodeId = @CtActivo
                      AND k.StartDate <= @HoyTarifa AND (k.EndDate IS NULL OR k.EndDate >= @HoyTarifa));
DECLARE @ContratosPrueba INT = @@ROWCOUNT;
INSERT dbo.RateComponent (TenantId, ContractId, ComponentTypeLookupId, BasisLookupId, ServiceTypeLookupId, PackageTypeLookupId, PricingModeLookupId, FlatAmount, EffectiveFrom, IsActive)
SELECT @TenantId, k.ContractId, @RcBase, @RbEnvio, @StStd, @PtBox, @PmFijo, 10.00, k.StartDate, 1
  FROM dbo.Contract k
 WHERE k.TenantId = @TenantId AND k.ContractNumber LIKE N'PRUEBA-TARIFA-%'
   AND NOT EXISTS (SELECT 1 FROM dbo.RateComponent rc WHERE rc.ContractId = k.ContractId AND rc.ComponentTypeLookupId = @RcBase
                      AND rc.ServiceTypeLookupId = @StStd AND rc.PackageTypeLookupId = @PtBox AND rc.IsActive = 1);
PRINT N'Tarifa de prueba para empacar: ' + CAST(@ContratosPrueba AS NVARCHAR(12)) + N' contratos PRUEBA-TARIFA creados en esta corrida.';

-- ---------------------------------------------------------------------------------------------------------------------
-- L. Términos de uso aceptados por los usuarios de prueba (si no, el API responde 403 «legal_acceptance_required» a todo
--    hasta que cada uno los acepte en pantalla). Se deja aceptada la versión vigente: la más reciente que ya aceptó alguien
--    en esta base (si nadie ha aceptado ninguna, 2026-10-21.1). Solo para los usuarios teikem+prueba-depot-*.
-- ---------------------------------------------------------------------------------------------------------------------
DECLARE @VerLegal NVARCHAR(40) = ISNULL((SELECT TOP 1 Version FROM dbo.LegalAcceptance ORDER BY AcceptedAtUtc DESC), N'2026-10-21.1');
INSERT dbo.LegalAcceptance (UserId, Version, Lang, IpAddress, UserAgent, AcceptedAtUtc)
SELECT u.UserId, @VerLegal, N'es', NULL, N'script de datos de prueba', @Ahora FROM #Usuarios u
 WHERE NOT EXISTS (SELECT 1 FROM dbo.LegalAcceptance l WHERE l.UserId = u.UserId AND l.Version = @VerLegal);
DECLARE @NUsuariosLegal INT = (SELECT COUNT(*) FROM #Usuarios);
PRINT N'Términos de uso: aceptados (versión ' + @VerLegal + N') para ' + CAST(@NUsuariosLegal AS NVARCHAR(12)) + N' usuarios de prueba.';

-- ---------------------------------------------------------------------------------------------------------------------
-- P. Posiciones de prueba para los libretos 13 a 19 (transferir, ajustar, daños y conteo; docs/pruebas/libreto-almacen-depot.md).
--    En el almacén ALM-DEPOT: zona «PRUEBA» (tipo Reserva) con las posiciones PRUEBA-B2 y PRUEBA-B3 (vacías, para mover y recuperar mercancía), y,
--    SOLO si el almacén no tiene ninguna posición de cuarentena activa, la zona «PRUEBA-Q» (tipo Cuarentena) con PRUEBA-Q1 (la que usa el libreto de daños).
--    No se tocan zonas ni posiciones que ya existan (si PRUEBA-Bn ya está, se deja; si estaba inactiva, se reactiva). No crea existencias.
-- ---------------------------------------------------------------------------------------------------------------------
DECLARE @WhPrueba INT = (SELECT TOP 1 WarehouseId FROM dbo.Warehouse WHERE TenantId = @TenantId AND Code = N'ALM-DEPOT' AND IsActive = 1);
DECLARE @PosCreadas INT = 0;
IF @WhPrueba IS NOT NULL
BEGIN
    DECLARE @ZtReserva INT = (SELECT TOP 1 LookupCodeId FROM dbo.LookupCode WHERE Entity = N'ZoneType' AND InternalCode = N'RESERVE' AND TenantId IS NULL);
    DECLARE @ZtCuarentena INT = (SELECT TOP 1 LookupCodeId FROM dbo.LookupCode WHERE Entity = N'ZoneType' AND InternalCode = N'QUARANTINE' AND TenantId IS NULL);
    IF @ZtReserva IS NULL OR @ZtCuarentena IS NULL
        THROW 52030, N'Falta el tipo de zona RESERVE o QUARANTINE (catálogo ZoneType). Corra db-update antes. No se tocó nada.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.WarehouseZone WHERE WarehouseId = @WhPrueba AND Code = N'PRUEBA')
        INSERT dbo.WarehouseZone (WarehouseId, Code, Name, ZoneTypeLookupId, IsActive) VALUES (@WhPrueba, N'PRUEBA', N'Posiciones de prueba', @ZtReserva, 1);
    UPDATE dbo.WarehouseZone SET IsActive = 1 WHERE WarehouseId = @WhPrueba AND Code = N'PRUEBA' AND IsActive = 0;
    DECLARE @ZonaPrueba INT = (SELECT WarehouseZoneId FROM dbo.WarehouseZone WHERE WarehouseId = @WhPrueba AND Code = N'PRUEBA');
    INSERT dbo.WarehouseBin (WarehouseZoneId, WarehouseId, Code, IsActive)
    SELECT @ZonaPrueba, @WhPrueba, v.Code, 1 FROM (VALUES (N'PRUEBA-B2'), (N'PRUEBA-B3')) v (Code)
     WHERE NOT EXISTS (SELECT 1 FROM dbo.WarehouseBin b WHERE b.WarehouseId = @WhPrueba AND b.Code = v.Code AND b.IsRemoved = 0);
    SET @PosCreadas = @@ROWCOUNT;
    UPDATE dbo.WarehouseBin SET IsActive = 1 WHERE WarehouseId = @WhPrueba AND Code IN (N'PRUEBA-B2', N'PRUEBA-B3') AND IsRemoved = 0 AND IsActive = 0;

    IF NOT EXISTS (SELECT 1 FROM dbo.WarehouseBin b JOIN dbo.WarehouseZone z ON z.WarehouseZoneId = b.WarehouseZoneId
                    WHERE b.WarehouseId = @WhPrueba AND b.IsActive = 1 AND z.IsActive = 1 AND z.ZoneTypeLookupId = @ZtCuarentena)
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM dbo.WarehouseZone WHERE WarehouseId = @WhPrueba AND Code = N'PRUEBA-Q')
            INSERT dbo.WarehouseZone (WarehouseId, Code, Name, ZoneTypeLookupId, IsActive) VALUES (@WhPrueba, N'PRUEBA-Q', N'Cuarentena de prueba', @ZtCuarentena, 1);
        UPDATE dbo.WarehouseZone SET IsActive = 1 WHERE WarehouseId = @WhPrueba AND Code = N'PRUEBA-Q' AND IsActive = 0;
        INSERT dbo.WarehouseBin (WarehouseZoneId, WarehouseId, Code, IsActive)
        SELECT z.WarehouseZoneId, @WhPrueba, N'PRUEBA-Q1', 1 FROM dbo.WarehouseZone z WHERE z.WarehouseId = @WhPrueba AND z.Code = N'PRUEBA-Q'
           AND NOT EXISTS (SELECT 1 FROM dbo.WarehouseBin b WHERE b.WarehouseId = @WhPrueba AND b.Code = N'PRUEBA-Q1' AND b.IsRemoved = 0);
        SET @PosCreadas = @PosCreadas + @@ROWCOUNT;
    END
END
PRINT N'Posiciones de prueba (PRUEBA-B2, PRUEBA-B3 y, si faltaba cuarentena, PRUEBA-Q1): ' + CAST(@PosCreadas AS NVARCHAR(12)) + N' creadas en esta corrida.'
    + CASE WHEN @WhPrueba IS NULL THEN N' (no hay almacén ALM-DEPOT activo: no se creó ninguna).' ELSE N'' END;

COMMIT;

-- ---------------------------------------------------------------------------------------------------------------------
-- D. Informe
-- ---------------------------------------------------------------------------------------------------------------------
PRINT N'';
PRINT N'LISTO. Compañía: Advance Depot. Roles PRUEBA creados en esta corrida: ' + CAST(@RolesCreados AS NVARCHAR(12)) + N' (de 2).';
PRINT N'Contraseña y PIN: los genéricos del libreto de almacén, sección 1.1.';
PRINT N'';

SELECT u.Orden AS [#], u.FullName AS Usuario, u.Email AS Correo, u.RoleName AS Rol,
       CASE WHEN u.ConPin = 1 THEN N'sí' ELSE N'no' END AS [PIN del aparato],
       CASE WHEN u.Creado = 1 THEN N'creado' ELSE N'ya existía (restablecido)' END AS Estado
  FROM #Usuarios u ORDER BY u.Orden;

SELECT r.Name AS Rol, COUNT(*) AS Permisos,
       MAX(CASE WHEN p.Code = N'warehouse.manage' THEN N'sí' ELSE N'no' END) AS [warehouse.manage],
       MAX(CASE WHEN p.Code = N'exitnotice.create' THEN N'sí' ELSE N'no' END) AS [exitnotice.create],
       MAX(CASE WHEN p.Code = N'warehouse.app.viewall' THEN N'sí' ELSE N'no' END) AS [warehouse.app.viewall],
       MAX(CASE WHEN p.Code = N'warehouse.app.reassign' THEN N'sí' ELSE N'no' END) AS [warehouse.app.reassign],
       MAX(CASE WHEN p.Code = N'orders.create' THEN N'sí' ELSE N'no' END) AS [orders.create]
  FROM dbo.Role r JOIN dbo.RolePermission rp ON rp.RoleId = r.RoleId JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId
 WHERE r.TenantId = @TenantId AND r.Name LIKE N'PRUEBA %almacén' GROUP BY r.Name ORDER BY r.Name;

-- Avisos: lo que el libreto da por hecho y este script no crea.
IF NOT EXISTS (SELECT 1 FROM dbo.TenantModule WHERE TenantId = @TenantId AND ModuleKey = N'WMS_LOTSERIAL' AND IsEnabled = 1)
    PRINT N'AVISO: Advance Depot no tiene encendido el módulo WMS_LOTSERIAL (Inventario por lote y serie).';
IF NOT EXISTS (SELECT 1 FROM dbo.Warehouse WHERE TenantId = @TenantId AND Code = N'ALM-DEPOT' AND IsActive = 1)
    PRINT N'AVISO: no existe el almacén ALM-DEPOT activo en Advance Depot.';
ELSE IF EXISTS (SELECT 1 FROM dbo.Warehouse w LEFT JOIN dbo.LookupCode lc ON lc.LookupCodeId = w.ReceivingModeLookupId
                 WHERE w.TenantId = @TenantId AND w.Code = N'ALM-DEPOT' AND (w.DefaultReceivingBinId IS NULL OR ISNULL(lc.InternalCode, N'') LIKE N'%DIRECT%'))
    PRINT N'AVISO: el almacén ALM-DEPOT no está en modo de recepción «con acomodo» o no tiene posición de recepción (el libreto usa R1). Revíselo en Almacén → Almacenes.';
IF NOT EXISTS (SELECT 1 FROM dbo.Client WHERE TenantId = @TenantId AND Name = N'AxisCare' AND IsActive = 1)
    PRINT N'AVISO: no existe el cliente AxisCare en Advance Depot: use otro cliente con tres productos y anótelo en la sección 1.3.';
IF NOT EXISTS (SELECT 1 FROM dbo.Product WHERE TenantId = @TenantId AND Sku = N'10270KDRSV-1' AND IsActive = 1)
    PRINT N'AVISO: no existe el producto 10270KDRSV-1 (P1 del libreto) en Advance Depot.';

END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    PRINT N'ERROR: se deshizo todo; la base quedó como estaba.';
    THROW;
END CATCH
GO
SET NOEXEC OFF;
