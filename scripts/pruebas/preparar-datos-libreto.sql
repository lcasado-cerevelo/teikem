-- =====================================================================================================================
-- preparar-datos-libreto.sql — deja listos los datos previos del libreto de pruebas manuales
--   docs/pruebas/libreto-solutions-proceso-y-nuevo.md  (sección 1 «Preparación» y anexo H)
--
-- ⚠ USUARIOS CON CONTRASEÑA CONOCIDA: SOLO TEST O COPIAS DE DESARROLLO. ESTE SCRIPT JAMÁS SE CORRE EN PRODUCCIÓN.
--   Crea nueve usuarios del personal teikem+prueba-<papel>@cerevelo.com y cuatro usuarios de PORTAL DEL CLIENTE
--   teikem+prueba-portal-<…>@cerevelo.com, todos con una contraseña genérica que está escrita en el libreto.
--   Además cambia los correos de TODOS los clientes de la base a teikem+cliente-<nombre>@cerevelo.com.
--   Es solo para pruebas: JAMÁS en producción.
--
-- Orden de uso (lo corre el dueño):
--   1. Restaurar la base de PRODUCCIÓN sobre la base de pruebas (la local de desarrollo o la de TEST).
--   2. Correr db-update en esa base.
--   3. Correr este script (en desarrollo):
--        sqlcmd -S "localhost,1433" -E -C -f 65001 -b -d Teikem -i scripts\pruebas\preparar-datos-libreto.sql
--      (en otro servidor: su nombre en -S, el nombre de la base en -d, y -U <usuario> en vez de -E si no es Windows)
--   4. Reiniciar el API (o esperar 5 minutos): los permisos y módulos se guardan en memoria.
--
-- El script NO revisa el nombre de la base: corre en la que se le indique con -d. A qué base se le corre lo decide el dueño.
-- NUNCA en producción: crea usuarios con contraseña conocida y cambia los correos de los clientes.
--
-- Idempotente: se puede correr las veces que haga falta; no duplica. Cada corrida RESTABLECE la contraseña genérica,
-- el rol y los permisos extra de los nueve usuarios teikem+prueba-* del personal y la contraseña, el acceso y el estatus de los
-- cuatro usuarios de portal teikem+prueba-portal-* (solo de esos). Todo va en una transacción. NO manda ningún correo.
--
-- Qué hace, en la compañía «Advance Solutions» (se busca por nombre):
--   A. Módulos del anexo H.2 encendidos (más CLIENT_PORTAL, que el portal del cliente necesita).
--   B. Roles: usa los de la compañía (TenantAdmin, SalesSupervisor, Sales, SalesOffice, WarehouseOperator; si alguno no
--      está clonado en la compañía, lo clona de la plantilla igual que hace el sistema) y crea los tres roles
--      «PRUEBA Consulta», «PRUEBA Editor de clientes» y «PRUEBA Solo avisos» con sus permisos exactos.
--   C. Los nueve usuarios de prueba (H.3), sin MFA, activos, miembros solo de Advance Solutions. Para la APP MÓVIL del personal
--      (Advance App) cada uno recibe `mobile.use` y los permisos de las pantallas que el libreto 18 prueba (ver #Req).
--   D. Los siete clientes PRUEBA-* (H.1) y los dos proveedores PRUEBA-PROVEEDOR (H.2).
--   P. Cuatro usuarios de PORTAL del cliente (H.5), ya ACTIVOS (sin invitación por correo), con la contraseña genérica y los términos
--      aceptados. El segundo paso (MFA) y la confirmación de la computadora nueva NO se pueden saltar en el portal: se hacen a mano
--      la primera vez que entra cada uno (el libreto 17 lo dice; el correo de confirmación lo manda el propio sistema al entrar).
--   E. Correos de TODOS los clientes de TODAS las compañías → teikem+cliente-<nombre>@cerevelo.com.
--   F. Informe: usuarios, permisos contra H.3, clientes, proveedores, almacén, IVU, facturación, reglas de aviso.
-- No crea productos (los crea el libreto 1) ni almacén (se usa el de Advance Solutions).
-- =====================================================================================================================
SET NOCOUNT ON;
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET ANSI_WARNINGS ON;
SET ANSI_PADDING ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET ARITHABORT ON;

IF OBJECT_ID(N'dbo.AspNetUsers') IS NULL OR OBJECT_ID(N'dbo.Tenant') IS NULL OR OBJECT_ID(N'dbo.ClientChain') IS NULL
BEGIN
    RAISERROR(N'ALTO: esta base no parece una base de Teikem al día (faltan tablas). Corra db-update antes. No se tocó nada.', 16, 1);
    SET NOEXEC ON;
END
GO

DROP TABLE IF EXISTS #Usuarios, #Req, #No, #Imp, #Eff, #Slug, #CpOwner, #Src, #Map, #UserNew, #Tok, #Portal, #PortalAcc;

BEGIN TRY
BEGIN TRAN;

DECLARE @Ahora DATETIME2 = SYSUTCDATETIME();
DECLARE @n INT, @msg NVARCHAR(2000);

-- ---------------------------------------------------------------------------------------------------------------------
-- 0. Compañía y catálogos (siempre por código, nunca por id)
-- ---------------------------------------------------------------------------------------------------------------------
DECLARE @TenantId INT;
SELECT @n = COUNT(*) FROM dbo.Tenant WHERE Name = N'Advance Solutions';
IF @n <> 1 THROW 51001, N'No encuentro UNA compañía llamada «Advance Solutions» (hay cero o más de una). No se tocó nada.', 1;
SELECT @TenantId = TenantId FROM dbo.Tenant WHERE Name = N'Advance Solutions';

DECLARE @KindInternal INT = (SELECT TOP 1 LookupCodeId FROM dbo.LookupCode WHERE Entity = N'UserKind' AND InternalCode = N'INTERNAL' AND TenantId IS NULL);
DECLARE @KindPortal   INT = (SELECT TOP 1 LookupCodeId FROM dbo.LookupCode WHERE Entity = N'UserKind' AND InternalCode = N'PORTAL' AND TenantId IS NULL);
DECLARE @MemberActive INT = (SELECT TOP 1 StatusCodeId FROM dbo.StatusCode WHERE Entity = N'MembershipStatus' AND InternalCode = N'ACTIVE');
DECLARE @ClientActive INT = (SELECT TOP 1 StatusCodeId FROM dbo.StatusCode WHERE Entity = N'ClientStatus' AND InternalCode = N'ACTIVE');
DECLARE @Net30        INT = (SELECT TOP 1 LookupCodeId FROM dbo.LookupCode WHERE Entity = N'PaymentTerm' AND InternalCode = N'NET30' AND (TenantId IS NULL OR TenantId = @TenantId) ORDER BY TenantId);
DECLARE @Currency     INT = (SELECT TOP 1 lc.LookupCodeId FROM dbo.LookupCode lc JOIN dbo.Tenant t ON t.TenantId = @TenantId
                              WHERE lc.Entity = N'Currency' AND lc.InternalCode = t.CurrencyCode AND (lc.TenantId IS NULL OR lc.TenantId = @TenantId) ORDER BY lc.TenantId);
DECLARE @EtClient     INT = (SELECT TOP 1 LookupCodeId FROM dbo.LookupCode WHERE Entity = N'EntityType' AND InternalCode = N'CLIENT' AND TenantId IS NULL);
DECLARE @EtContact    INT = (SELECT TOP 1 LookupCodeId FROM dbo.LookupCode WHERE Entity = N'EntityType' AND InternalCode = N'CLIENT_CONTACT' AND TenantId IS NULL);
DECLARE @EtLocation   INT = (SELECT TOP 1 LookupCodeId FROM dbo.LookupCode WHERE Entity = N'EntityType' AND InternalCode = N'LOCATION' AND TenantId IS NULL);
DECLARE @EtPortalUser INT = (SELECT TOP 1 LookupCodeId FROM dbo.LookupCode WHERE Entity = N'EntityType' AND InternalCode = N'PORTAL_USER' AND TenantId IS NULL);
DECLARE @CtEmail      INT = (SELECT TOP 1 LookupCodeId FROM dbo.LookupCode WHERE Entity = N'ContactType' AND InternalCode = N'EMAIL' AND TenantId IS NULL);

IF @KindInternal IS NULL OR @KindPortal IS NULL OR @MemberActive IS NULL OR @ClientActive IS NULL OR @Net30 IS NULL
   OR @EtClient IS NULL OR @EtContact IS NULL OR @CtEmail IS NULL
    THROW 51002, N'Falta algún valor de catálogo (UserKind INTERNAL/PORTAL, MembershipStatus ACTIVE, ClientStatus ACTIVE, PaymentTerm NET30, EntityType CLIENT/CLIENT_CONTACT, ContactType EMAIL). ¿Se corrió db-update? No se tocó nada.', 1;

-- Contraseña genérica de los usuarios de prueba (la que está en el libreto, sección 1.1). Hash de ASP.NET Identity V3
-- (PBKDF2-HMAC-SHA512, 600 000 vueltas: el mismo PasswordHasher del sistema), calculado con el código del sistema.
DECLARE @HashGenerico NVARCHAR(200) = N'AQAAAAIACSfAAAAAEPtNDwGiq+bS9hT3V/yP7QOjM/OvFwz9V8DDOJpA0SVKasiPauAZQ/x9UhGvcHNDvA==';

-- ---------------------------------------------------------------------------------------------------------------------
-- A. Módulos (H.2)
-- ---------------------------------------------------------------------------------------------------------------------
DECLARE @Modulos TABLE (ModuleKey VARCHAR(40) PRIMARY KEY);
INSERT @Modulos VALUES ('SALES_ORDERS'), ('PURCHASING'), ('BILLING'), ('TAX'), ('CATALOG'), ('WMS_LOTSERIAL'), ('INTEGRATIONS'), ('CLIENT_PORTAL');
IF EXISTS (SELECT 1 FROM @Modulos m WHERE NOT EXISTS (SELECT 1 FROM dbo.ModuleDefinition d WHERE d.ModuleKey = m.ModuleKey))
    THROW 51003, N'Falta algún módulo del anexo H.2 en ModuleDefinition. ¿Se corrió db-update? No se tocó nada.', 1;
DECLARE @ModEncendidos INT = 0;
UPDATE tm SET IsEnabled = 1, EnabledAtUtc = @Ahora
  FROM dbo.TenantModule tm JOIN @Modulos m ON m.ModuleKey = tm.ModuleKey WHERE tm.TenantId = @TenantId AND tm.IsEnabled = 0;
SET @ModEncendidos += @@ROWCOUNT;
INSERT dbo.TenantModule (TenantId, ModuleKey, IsEnabled, EnabledAtUtc)
SELECT @TenantId, m.ModuleKey, 1, @Ahora FROM @Modulos m
 WHERE NOT EXISTS (SELECT 1 FROM dbo.TenantModule tm WHERE tm.TenantId = @TenantId AND tm.ModuleKey = m.ModuleKey);
SET @ModEncendidos += @@ROWCOUNT;

-- ---------------------------------------------------------------------------------------------------------------------
-- B. Roles
-- ---------------------------------------------------------------------------------------------------------------------
CREATE TABLE #Usuarios (
    Orden INT NOT NULL, Papel NVARCHAR(30) COLLATE DATABASE_DEFAULT NOT NULL PRIMARY KEY,
    Email NVARCHAR(256) COLLATE DATABASE_DEFAULT NOT NULL, FullName NVARCHAR(150) COLLATE DATABASE_DEFAULT NOT NULL,
    RoleName NVARCHAR(160) COLLATE DATABASE_DEFAULT NOT NULL, EsPlantilla BIT NOT NULL,
    UserId INT NULL, RoleId INT NULL, Creado BIT NOT NULL DEFAULT 0);
INSERT #Usuarios (Orden, Papel, Email, FullName, RoleName, EsPlantilla) VALUES
 (1, N'admin',           N'teikem+prueba-admin@cerevelo.com',           N'PRUEBA Administrador',        N'TenantAdmin',               1),
 (2, N'supervisor',      N'teikem+prueba-supervisor@cerevelo.com',      N'PRUEBA Supervisor de ventas', N'SalesSupervisor',           1),
 (3, N'ventas1',         N'teikem+prueba-ventas1@cerevelo.com',         N'PRUEBA Ventas 1',             N'Sales',                     1),
 (4, N'ventas2',         N'teikem+prueba-ventas2@cerevelo.com',         N'PRUEBA Ventas 2',             N'Sales',                     1),
 (5, N'oficina',         N'teikem+prueba-oficina@cerevelo.com',         N'PRUEBA Oficina',              N'SalesOffice',               1),
 (6, N'almacen',         N'teikem+prueba-almacen@cerevelo.com',         N'PRUEBA Almacén',              N'WarehouseOperator',         1),
 (7, N'consulta',        N'teikem+prueba-consulta@cerevelo.com',        N'PRUEBA Consulta',             N'PRUEBA Consulta',           0),
 (8, N'editor-clientes', N'teikem+prueba-editor-clientes@cerevelo.com', N'PRUEBA Editor de clientes',   N'PRUEBA Editor de clientes', 0),
 (9, N'solo-avisos',     N'teikem+prueba-solo-avisos@cerevelo.com',     N'PRUEBA Solo avisos',          N'PRUEBA Solo avisos',        0);

-- Permisos que cada papel USA en el libreto (tabla H.3). El administrador los tiene todos por su rol.
CREATE TABLE #Req (Papel NVARCHAR(30) COLLATE DATABASE_DEFAULT NOT NULL, Code NVARCHAR(160) COLLATE DATABASE_DEFAULT NOT NULL, PRIMARY KEY (Papel, Code));
INSERT #Req (Papel, Code) VALUES
 (N'supervisor', N'sales.view'), (N'supervisor', N'sales.create'), (N'supervisor', N'sales.pricelist'), (N'supervisor', N'sales.chain'),
 (N'supervisor', N'sales.analysis.view'), (N'supervisor', N'sales.analysis.manage'), (N'supervisor', N'sales.modify'), (N'supervisor', N'sales.tax'),
 (N'supervisor', N'sales.modify.approve'), (N'supervisor', N'clients.read'),
 (N'ventas1', N'sales.view'), (N'ventas1', N'sales.create'), (N'ventas1', N'clients.read'), (N'ventas1', N'sales.price'),
 (N'ventas2', N'sales.view'), (N'ventas2', N'sales.create'), (N'ventas2', N'clients.read'),
 (N'oficina', N'sales.view'), (N'oficina', N'sales.modify'), (N'oficina', N'sales.analysis.view'), (N'oficina', N'sales.quickbooks.view'),
 (N'oficina', N'sales.quickbooks.export'), (N'oficina', N'sales.quickbooks.mark'), (N'oficina', N'clients.read'),
 (N'almacen', N'inventory.view'), (N'almacen', N'products.view'), (N'almacen', N'receipts.view'), (N'almacen', N'pickbatches.view'),
 (N'almacen', N'kardex.view'), (N'almacen', N'warehouse.receive'), (N'almacen', N'warehouse.pick'), (N'almacen', N'warehouse.issue'), (N'almacen', N'sales.view'),
 (N'consulta', N'products.view'), (N'consulta', N'inventory.view'), (N'consulta', N'receipts.view'), (N'consulta', N'pickbatches.view'),
 (N'consulta', N'kardex.view'), (N'consulta', N'sales.view'), (N'consulta', N'clients.read'), (N'consulta', N'purchasing.view'),
 (N'consulta', N'billing.view'), (N'consulta', N'sales.analysis.view'),
 (N'editor-clientes', N'clients.read'), (N'editor-clientes', N'clients.update'), (N'editor-clientes', N'sales.view'),
 (N'solo-avisos', N'notifications.manage'),
 -- APP MÓVIL del personal (Advance App, libreto 18): entra quien tiene mobile.use; cada pantalla pide su permiso.
 --   Pedidos = sales.create (+ sales.view para «Mis pedidos»), Clientes = clients.read, Consignatarios = locations.read,
 --   Almacén (consulta) = inventory.view, «Pulso del día» = analytics.view y «Necesita tu atención» = pulse.attention.
 (N'admin', N'mobile.use'),
 (N'supervisor', N'mobile.use'), (N'supervisor', N'pulse.attention'), (N'supervisor', N'analytics.view'),
 (N'ventas1', N'mobile.use'), (N'ventas1', N'locations.read'), (N'ventas1', N'inventory.view'),
 (N'ventas2', N'mobile.use'), (N'ventas2', N'inventory.view'),
 (N'oficina', N'mobile.use'), (N'oficina', N'sales.create'),
 (N'almacen', N'mobile.use'), (N'almacen', N'pulse.attention'), (N'almacen', N'analytics.view'),
 (N'consulta', N'mobile.use');

-- Permisos que cada papel NO debe tener (columna «Lo que NO debe tener» de H.3). Solo se comprueba y se avisa.
CREATE TABLE #No (Papel NVARCHAR(30) COLLATE DATABASE_DEFAULT NOT NULL, Code NVARCHAR(160) COLLATE DATABASE_DEFAULT NOT NULL, PRIMARY KEY (Papel, Code));
INSERT #No (Papel, Code) VALUES
 (N'ventas1', N'sales.modify'),
 (N'ventas2', N'sales.price'), (N'ventas2', N'sales.chain'), (N'ventas2', N'locations.read'),
 (N'oficina', N'sales.tax'), (N'oficina', N'sales.modify.approve'), (N'oficina', N'warehouse.reopen-pack'), (N'oficina', N'billing.approve'),
 (N'almacen', N'purchasing.receive'), (N'almacen', N'orders.create'), (N'almacen', N'warehouse.reopen-pack'),
 (N'editor-clientes', N'tax.manage'),
 (N'solo-avisos', N'sales.view');

IF EXISTS (SELECT 1 FROM (SELECT Code FROM #Req UNION SELECT Code FROM #No) x WHERE NOT EXISTS (SELECT 1 FROM dbo.Permission p WHERE p.Code = x.Code))
BEGIN
    SELECT @msg = N'Faltan permisos en la base (¿se corrió db-update y arrancó el API al menos una vez?): '
                + STRING_AGG(x.Code, N', ') FROM (SELECT Code FROM #Req UNION SELECT Code FROM #No) x
     WHERE NOT EXISTS (SELECT 1 FROM dbo.Permission p WHERE p.Code = x.Code);
    THROW 51004, @msg, 1;
END

-- B.1 Roles de la compañía: si la plantilla no está clonada en Advance Solutions, se clona (mismo nombre, descripción y
--     permisos), igual que PermissionService.CloneTemplatesAsync. Un rol de la compañía que ya exista NO se modifica.
DECLARE @RolesClonados INT = 0, @RolNombre NVARCHAR(160), @RolTplId INT, @RolId INT;
DECLARE cur CURSOR LOCAL FAST_FORWARD FOR SELECT DISTINCT RoleName FROM #Usuarios WHERE EsPlantilla = 1;
OPEN cur; FETCH NEXT FROM cur INTO @RolNombre;
WHILE @@FETCH_STATUS = 0
BEGIN
    SET @RolId = (SELECT RoleId FROM dbo.Role WHERE TenantId = @TenantId AND Name = @RolNombre);
    IF @RolId IS NULL
    BEGIN
        SET @RolTplId = (SELECT RoleId FROM dbo.Role WHERE TenantId IS NULL AND Name = @RolNombre);
        IF @RolTplId IS NULL
        BEGIN
            SET @msg = N'No existe el rol «' + @RolNombre + N'» ni en Advance Solutions ni como plantilla. Corra db-update antes. No se tocó nada.';
            THROW 51005, @msg, 1;
        END
        INSERT dbo.Role (TenantId, Name, DescriptionJson, IsSystem, IsActive)
        SELECT @TenantId, Name, DescriptionJson, 0, 1 FROM dbo.Role WHERE RoleId = @RolTplId;
        SET @RolId = SCOPE_IDENTITY();
        INSERT dbo.RolePermission (RoleId, PermissionId) SELECT @RolId, PermissionId FROM dbo.RolePermission WHERE RoleId = @RolTplId;
        SET @RolesClonados += 1;
        PRINT N'  Rol «' + @RolNombre + N'» no estaba en Advance Solutions: se clonó de la plantilla.';
    END
    ELSE IF EXISTS (SELECT 1 FROM dbo.Role WHERE RoleId = @RolId AND IsActive = 0)
    BEGIN
        UPDATE dbo.Role SET IsActive = 1 WHERE RoleId = @RolId;
        PRINT N'  Rol «' + @RolNombre + N'» estaba dado de baja en Advance Solutions: se reactivó.';
    END
    UPDATE #Usuarios SET RoleId = @RolId WHERE RoleName = @RolNombre;
    FETCH NEXT FROM cur INTO @RolNombre;
END
CLOSE cur; DEALLOCATE cur;

-- B.2 Los tres roles PRUEBA: se crean y sus permisos quedan EXACTAMENTE los de H.3 (son roles de este script).
DECLARE @RolesPrueba TABLE (Papel NVARCHAR(30), RoleName NVARCHAR(160), Es NVARCHAR(200), En NVARCHAR(200));
INSERT @RolesPrueba VALUES
 (N'consulta',        N'PRUEBA Consulta',           N'Rol de pruebas: solo ver',                         N'Test role: view only'),
 (N'editor-clientes', N'PRUEBA Editor de clientes', N'Rol de pruebas: edita clientes, sin impuestos',    N'Test role: edits clients, no taxes'),
 (N'solo-avisos',     N'PRUEBA Solo avisos',        N'Rol de pruebas: solo administra reglas de aviso',  N'Test role: only manages notification rules');
DECLARE @RolesPruebaCreados INT = 0;
INSERT dbo.Role (TenantId, Name, DescriptionJson, IsSystem, IsActive)
SELECT @TenantId, rp.RoleName, N'{"es":"' + rp.Es + N'","en":"' + rp.En + N'"}', 0, 1 FROM @RolesPrueba rp
 WHERE NOT EXISTS (SELECT 1 FROM dbo.Role r WHERE r.TenantId = @TenantId AND r.Name = rp.RoleName);
SET @RolesPruebaCreados = @@ROWCOUNT;
UPDATE r SET IsActive = 1 FROM dbo.Role r JOIN @RolesPrueba rp ON rp.RoleName = r.Name WHERE r.TenantId = @TenantId AND r.IsActive = 0;
UPDATE u SET RoleId = r.RoleId FROM #Usuarios u JOIN dbo.Role r ON r.TenantId = @TenantId AND r.Name = u.RoleName WHERE u.EsPlantilla = 0;

DELETE rp FROM dbo.RolePermission rp JOIN #Usuarios u ON u.RoleId = rp.RoleId AND u.EsPlantilla = 0
 WHERE NOT EXISTS (SELECT 1 FROM #Req q JOIN dbo.Permission p ON p.Code = q.Code WHERE q.Papel = u.Papel AND p.PermissionId = rp.PermissionId);
INSERT dbo.RolePermission (RoleId, PermissionId)
SELECT u.RoleId, p.PermissionId FROM #Usuarios u JOIN #Req q ON q.Papel = u.Papel JOIN dbo.Permission p ON p.Code = q.Code
 WHERE u.EsPlantilla = 0 AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission rp WHERE rp.RoleId = u.RoleId AND rp.PermissionId = p.PermissionId);

-- ---------------------------------------------------------------------------------------------------------------------
-- C. Usuarios de prueba (solo teikem+prueba-*)
-- ---------------------------------------------------------------------------------------------------------------------
IF EXISTS (SELECT 1 FROM #Usuarios u JOIN dbo.AspNetUsers a ON a.NormalizedEmail = UPPER(u.Email) OR a.NormalizedUserName = UPPER(u.Email)
            WHERE ISNULL(a.UserKindLookupId, @KindInternal) <> @KindInternal)
    THROW 51006, N'Uno de los correos teikem+prueba-* ya existe como usuario de portal, de servicio o chofer. Revíselo a mano. No se tocó nada.', 1;

INSERT dbo.AspNetUsers (UserName, NormalizedUserName, Email, NormalizedEmail, EmailConfirmed, PasswordHash, SecurityStamp, ConcurrencyStamp,
                        PhoneNumberConfirmed, TwoFactorEnabled, LockoutEnabled, AccessFailedCount, FullName, DefaultTenantId, UserKindLookupId,
                        IsActive, CreatedAtUtc, IsPlatformAdmin, OnboardingRequired, MustChangePassword, EmailVerifiedUtc, LockoutLevel)
SELECT u.Email, UPPER(u.Email), u.Email, UPPER(u.Email), 1, @HashGenerico, UPPER(REPLACE(CAST(NEWID() AS NVARCHAR(36)), N'-', N'')), CAST(NEWID() AS NVARCHAR(36)),
       0, 0, 1, 0, u.FullName, @TenantId, @KindInternal, 1, @Ahora, 0, 0, 0, @Ahora, 0
  FROM #Usuarios u
 WHERE NOT EXISTS (SELECT 1 FROM dbo.AspNetUsers a WHERE a.NormalizedEmail = UPPER(u.Email) OR a.NormalizedUserName = UPPER(u.Email));
DECLARE @UsuariosCreados INT = @@ROWCOUNT;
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

-- Membresía: solo Advance Solutions, activa, sin MFA individual
INSERT dbo.UserTenant (UserId, TenantId, IsDefault, StatusCodeId, JoinedAtUtc, MfaRequired)
SELECT u.UserId, @TenantId, 1, @MemberActive, @Ahora, 0 FROM #Usuarios u
 WHERE NOT EXISTS (SELECT 1 FROM dbo.UserTenant ut WHERE ut.UserId = u.UserId AND ut.TenantId = @TenantId);
UPDATE ut SET StatusCodeId = @MemberActive, MfaRequired = 0, IsDefault = 1
  FROM dbo.UserTenant ut JOIN #Usuarios u ON u.UserId = ut.UserId WHERE ut.TenantId = @TenantId;

-- Rol: exactamente uno, el de la tabla H.3
DELETE ur FROM dbo.UserRole ur JOIN #Usuarios u ON u.UserId = ur.UserId WHERE ur.TenantId = @TenantId AND ur.RoleId <> u.RoleId;
INSERT dbo.UserRole (UserId, RoleId, TenantId, GrantedAtUtc)
SELECT u.UserId, u.RoleId, @TenantId, @Ahora FROM #Usuarios u
 WHERE NOT EXISTS (SELECT 1 FROM dbo.UserRole ur WHERE ur.UserId = u.UserId AND ur.RoleId = u.RoleId AND ur.TenantId = @TenantId);

-- Permisos efectivos = permisos del rol + extras + implícitos. Reglas de «implícito» copiadas de
-- PermissionCatalog.Implied y MenuPermissions.EditImplies / ViewImplies (src/Teikem.Domain/Constants), para no dar como
-- «permiso extra» algo que el rol ya da solo (por ejemplo sales.create ⇒ sales.view).
CREATE TABLE #Imp (Src NVARCHAR(160) COLLATE DATABASE_DEFAULT NOT NULL, Dst NVARCHAR(160) COLLATE DATABASE_DEFAULT NOT NULL);
INSERT #Imp (Src, Dst) VALUES
 (N'warehouse.count', N'warehouse.count.capture'), (N'inventory.adjust', N'warehouse.transfer'), (N'intercompany.manage', N'intercompany.view'),
 (N'orders.create', N'orders.view'), (N'orders.edit', N'orders.view'), (N'orders.cancel', N'orders.view'),
 (N'trips.plan', N'dispatch.view'), (N'trips.dispatch', N'dispatch.view'), (N'trips.close', N'dispatch.view'), (N'trips.optimize', N'dispatch.view'),
 (N'claims.manage', N'claims.view'), (N'warehouse.manage', N'warehouses.view'), (N'warehouse.manage', N'bins.view'),
 (N'inventory.manage', N'products.view'), (N'warehouse.damage', N'products.view'),
 (N'purchasing.manage', N'purchasing.view'), (N'purchasing.manage', N'suppliers.view'), (N'purchasing.manage', N'purchaseaccounting.view'),
 (N'suppliers.manage', N'suppliers.view'), (N'purchaseaccounting.manage', N'purchaseaccounting.view'),
 (N'warehouses.manage', N'warehouses.view'), (N'bins.manage', N'bins.view'), (N'dispatchaccounting.manage', N'dispatchaccounting.view'),
 (N'purchasing.receive', N'purchasing.view'), (N'purchasing.quickbooks', N'purchasing.view'), (N'exitnotice.create', N'notices.view'),
 (N'warehouse.receive', N'receipts.view'), (N'warehouse.receive', N'notices.view'), (N'warehouse.pick', N'pickbatches.view'),
 (N'warehouse.issue', N'pickbatches.view'), (N'warehouse.reopen-pack', N'pickbatches.view'),
 (N'inventory.adjust', N'adjustments.view'), (N'inventory.adjust', N'kardex.view'), (N'inventory.adjust.multi', N'adjustments.view'),
 (N'warehouse.transfer', N'adjustments.view'), (N'warehouse.adjust', N'adjustments.view'),
 (N'warehouse.count', N'counts.view'), (N'warehouse.count.capture', N'counts.view'), (N'warehouse.crossdock', N'crossdock.view'),
 (N'rental.manage', N'rental.view'),
 (N'sales.create', N'sales.view'), (N'sales.pricelist', N'sales.view'), (N'sales.chain', N'clients.read'), (N'sales.modify', N'sales.view'),
 (N'sales.tax', N'sales.view'), (N'sales.modify.approve', N'sales.view'), (N'sales.quickbooks.mark', N'sales.view'),
 (N'sales.quickbooks.export', N'sales.view'), (N'sales.quickbooks.view', N'sales.view'), (N'sales.analysis.view', N'sales.view'),
 (N'sales.analysis.manage', N'sales.view'),
 (N'billing.generate', N'billing.view'), (N'billing.generate', N'dispatchaccounting.view'), (N'billing.approve', N'billing.view'),
 (N'billing.export', N'billing.view'), (N'billing.export', N'dispatchaccounting.view'), (N'billing.credit', N'billing.view'),
 (N'billing.consignment.pay', N'billing.view'),
 (N'tax.manage', N'tax.view'), (N'clients.create', N'clients.read'), (N'clients.update', N'clients.read'), (N'clients.create_basic', N'clients.read'),
 (N'sales.approve_client', N'clients.read'), (N'notifications.manage', N'notifications.view'),
 (N'warehouses.view', N'inventory.view'), (N'bins.view', N'inventory.view'), (N'products.view', N'inventory.view'),
 (N'suppliers.view', N'purchasing.view'), (N'notices.view', N'inventory.view'), (N'receipts.view', N'inventory.view'),
 (N'pickbatches.view', N'inventory.view'), (N'adjustments.view', N'inventory.view'), (N'counts.view', N'inventory.view'),
 (N'crossdock.view', N'inventory.view'), (N'kardex.view', N'inventory.view'), (N'purchaseaccounting.view', N'purchasing.view'),
 (N'dispatchaccounting.view', N'billing.view');

CREATE TABLE #Eff (Papel NVARCHAR(30) COLLATE DATABASE_DEFAULT NOT NULL, Code NVARCHAR(160) COLLATE DATABASE_DEFAULT NOT NULL, PRIMARY KEY (Papel, Code));
INSERT #Eff (Papel, Code)
SELECT DISTINCT u.Papel, p.Code FROM #Usuarios u JOIN dbo.RolePermission rp ON rp.RoleId = u.RoleId JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId;
WHILE 1 = 1
BEGIN
    INSERT #Eff (Papel, Code) SELECT DISTINCT e.Papel, i.Dst FROM #Eff e JOIN #Imp i ON i.Src = e.Code
     WHERE NOT EXISTS (SELECT 1 FROM #Eff x WHERE x.Papel = e.Papel AND x.Code = i.Dst);
    IF @@ROWCOUNT = 0 BREAK;
END

-- Permisos extra: exactamente los de H.3 que el rol no da (ni directo ni implícito). Hoy: sales.price en Ventas 1 y los
-- que le falten al rol de la compañía respecto a la tabla (se listan en el informe).
DELETE up FROM dbo.UserPermission up JOIN #Usuarios u ON u.UserId = up.UserId
 WHERE up.TenantId = @TenantId
   AND NOT EXISTS (SELECT 1 FROM #Req q JOIN dbo.Permission p ON p.Code = q.Code
                    WHERE q.Papel = u.Papel AND p.PermissionId = up.PermissionId
                      AND NOT EXISTS (SELECT 1 FROM #Eff e WHERE e.Papel = q.Papel AND e.Code = q.Code));
INSERT dbo.UserPermission (UserId, TenantId, PermissionId, GrantedAtUtc)
SELECT u.UserId, @TenantId, p.PermissionId, @Ahora
  FROM #Usuarios u JOIN #Req q ON q.Papel = u.Papel JOIN dbo.Permission p ON p.Code = q.Code
 WHERE NOT EXISTS (SELECT 1 FROM #Eff e WHERE e.Papel = q.Papel AND e.Code = q.Code)
   AND NOT EXISTS (SELECT 1 FROM dbo.UserPermission up WHERE up.UserId = u.UserId AND up.TenantId = @TenantId AND up.PermissionId = p.PermissionId);

-- efectivos finales (rol + extras + implícitos), para el informe
INSERT #Eff (Papel, Code)
SELECT DISTINCT u.Papel, p.Code FROM #Usuarios u JOIN dbo.UserPermission up ON up.UserId = u.UserId AND up.TenantId = @TenantId
  JOIN dbo.Permission p ON p.PermissionId = up.PermissionId
 WHERE NOT EXISTS (SELECT 1 FROM #Eff x WHERE x.Papel = u.Papel AND x.Code = p.Code);
WHILE 1 = 1
BEGIN
    INSERT #Eff (Papel, Code) SELECT DISTINCT e.Papel, i.Dst FROM #Eff e JOIN #Imp i ON i.Src = e.Code
     WHERE NOT EXISTS (SELECT 1 FROM #Eff x WHERE x.Papel = e.Papel AND x.Code = i.Dst);
    IF @@ROWCOUNT = 0 BREAK;
END

DECLARE @AdminPruebaId INT = (SELECT UserId FROM #Usuarios WHERE Papel = N'admin');

-- ---------------------------------------------------------------------------------------------------------------------
-- D. Clientes PRUEBA-* (H.1) y proveedores (H.2)
-- ---------------------------------------------------------------------------------------------------------------------
DECLARE @Clientes TABLE (Orden INT, Name NVARCHAR(200), Code NVARCHAR(10), ClientId INT NULL);
INSERT @Clientes (Orden, Name, Code) VALUES
 (1, N'PRUEBA-FARM 1',       N'PRUEBA-F1'),
 (2, N'PRUEBA-FARM 2',       N'PRUEBA-F2'),
 (3, N'PRUEBA-FARM 3',       N'PRUEBA-F3'),
 (4, N'PRUEBA-FARMACIA 4',   N'PRUEBA-F4'),
 (5, N'PRUEBA-OTRA 1',       N'PRUEBA-O1'),
 (6, N'PRUEBA-SIN CADENA 1', N'PRUEBA-SC1'),
 (7, N'PRUEBA-INT 1',        N'PRUEBA-I1');

IF EXISTS (SELECT 1 FROM @Clientes c JOIN dbo.Client x ON x.TenantId = @TenantId AND x.Code = c.Code AND x.Name <> c.Name)
    THROW 51007, N'Un código PRUEBA-xx de cliente ya lo usa otro cliente de Advance Solutions. Revíselo a mano. No se tocó nada.', 1;
IF EXISTS (SELECT 1 FROM @Clientes c JOIN dbo.Client x ON x.TenantId = @TenantId AND x.Name = c.Name GROUP BY c.Name HAVING COUNT(*) > 1)
    THROW 51008, N'Hay más de un cliente con el mismo nombre PRUEBA-* en Advance Solutions. Revíselo a mano. No se tocó nada.', 1;

DECLARE @NuevosClientes TABLE (ClientId INT);
INSERT dbo.Client (TenantId, Code, Name, PaymentTermLookupId, CurrencyLookupId, StatusCodeId, IsActive, CreatedAtUtc, CreatedBy, AutoPrintLabels)
OUTPUT inserted.ClientId INTO @NuevosClientes (ClientId)
SELECT @TenantId, c.Code, c.Name, @Net30, @Currency, @ClientActive, 1, @Ahora, @AdminPruebaId, ISNULL(t.PrintLabelsDirect, 0)
  FROM @Clientes c JOIN dbo.Tenant t ON t.TenantId = @TenantId
 WHERE NOT EXISTS (SELECT 1 FROM dbo.Client x WHERE x.TenantId = @TenantId AND x.Name = c.Name)
 ORDER BY c.Orden;
DECLARE @ClientesCreados INT = (SELECT COUNT(*) FROM @NuevosClientes);
-- historial de estatus desde el inicio, como hace ClientService al crear
INSERT dbo.EntityStatusHistory (TenantId, EntityTypeLookupId, EntityId, FromStatusCodeId, ToStatusCodeId, ChangedAtUtc, ChangedBy)
SELECT @TenantId, @EtClient, n.ClientId, NULL, @ClientActive, @Ahora, @AdminPruebaId FROM @NuevosClientes n;

UPDATE c SET ClientId = x.ClientId FROM @Clientes c JOIN dbo.Client x ON x.TenantId = @TenantId AND x.Name = c.Name;
-- en cada corrida: activos (no prospectos) y a crédito de 30 días. La cadena, la ruta, el vendedor preferido y la exención
-- NO se tocan aquí si el cliente ya existía (los asignan los libretos): nacen vacíos.
UPDATE x SET IsActive = 1, StatusCodeId = @ClientActive, PaymentTermLookupId = @Net30
  FROM dbo.Client x JOIN @Clientes c ON c.ClientId = x.ClientId
 WHERE x.IsActive = 0 OR x.StatusCodeId <> @ClientActive OR ISNULL(x.PaymentTermLookupId, 0) <> @Net30;

-- PRUEBA-FARM 1: contacto «PRUEBA Contacto» con su correo de prueba
DECLARE @Farm1 INT = (SELECT ClientId FROM @Clientes WHERE Name = N'PRUEBA-FARM 1');
DECLARE @CorreoFarm1 NVARCHAR(200) = N'teikem+cliente-prueba-farm-1@cerevelo.com';
DECLARE @ContactoId INT = (SELECT TOP 1 ClientContactId FROM dbo.ClientContact WHERE ClientId = @Farm1 AND FullName = N'PRUEBA Contacto' ORDER BY ClientContactId);
IF @ContactoId IS NULL
BEGIN
    INSERT dbo.ClientContact (ClientId, FullName, Role, IsPrimary, IsActive, ReceivesEmailNotifications)
    SELECT @Farm1, N'PRUEBA Contacto', NULL,
           CASE WHEN EXISTS (SELECT 1 FROM dbo.ClientContact WHERE ClientId = @Farm1 AND IsPrimary = 1 AND IsActive = 1) THEN 0 ELSE 1 END, 1, 0;
    SET @ContactoId = SCOPE_IDENTITY();
END
ELSE UPDATE dbo.ClientContact SET IsActive = 1 WHERE ClientContactId = @ContactoId AND IsActive = 0;
IF NOT EXISTS (SELECT 1 FROM dbo.ContactPoint WHERE TenantId = @TenantId AND OwnerEntityLookupId = @EtContact AND OwnerId = @ContactoId
                AND ContactTypeLookupId = @CtEmail AND IsActive = 1)
    INSERT dbo.ContactPoint (TenantId, OwnerEntityLookupId, OwnerId, ContactTypeLookupId, Value, IsPrimary, IsActive, CreatedAtUtc)
    VALUES (@TenantId, @EtContact, @ContactoId, @CtEmail, @CorreoFarm1, 1, 1, @Ahora);

-- Proveedores
DECLARE @Proveedores TABLE (Name NVARCHAR(200));
INSERT @Proveedores VALUES (N'PRUEBA-PROVEEDOR 1'), (N'PRUEBA-PROVEEDOR 2');
UPDATE s SET IsActive = 1 FROM dbo.Supplier s JOIN @Proveedores p ON p.Name = s.Name
 WHERE s.TenantId = @TenantId AND s.IsActive = 0
   AND NOT EXISTS (SELECT 1 FROM dbo.Supplier a WHERE a.TenantId = @TenantId AND a.Name = s.Name AND a.IsActive = 1)
   AND s.SupplierId = (SELECT MIN(b.SupplierId) FROM dbo.Supplier b WHERE b.TenantId = @TenantId AND b.Name = s.Name);
INSERT dbo.Supplier (TenantId, Name, IsActive)
SELECT @TenantId, p.Name, 1 FROM @Proveedores p
 WHERE NOT EXISTS (SELECT 1 FROM dbo.Supplier s WHERE s.TenantId = @TenantId AND s.Name = p.Name AND s.IsActive = 1);
DECLARE @ProveedoresCreados INT = @@ROWCOUNT;

-- ---------------------------------------------------------------------------------------------------------------------
-- P. Usuarios de PORTAL del cliente (H.5). Se dejan ya ACTIVOS, como los dejaría aceptar la invitación, pero sin mandar ningún
--    correo: cuenta de tipo PORTAL (sin UserTenant, igual que PortalUserService.InviteAsync), contraseña genérica, correo
--    confirmado, sin primer ingreso ni cambio de contraseña, y un PortalUser (compañía + cliente + rol) por cada acceso.
--    Lo que el script NO puede dejar hecho (lo exige el portal siempre): confirmar la computadora nueva (llega un correo al
--    entrar) y el segundo paso MFA (se inscribe al primer ingreso). Una cuenta con segundo paso ya inscrito lo conserva.
--    Cuatro usuarios: FARM 1 (administrador), INT 1 (administrador), solo lectura de FARM 1 y una persona con DOS clientes
--    (FARM 1 e INT 1, operador). No hay usuario de consignatario: Advance Solutions no tiene entrega ni consignatarios.
-- ---------------------------------------------------------------------------------------------------------------------
DECLARE @PsActive INT = (SELECT TOP 1 StatusCodeId FROM dbo.StatusCode WHERE Entity = N'PortalUserStatus' AND InternalCode = N'ACTIVE');
DECLARE @PsInvited INT = (SELECT TOP 1 StatusCodeId FROM dbo.StatusCode WHERE Entity = N'PortalUserStatus' AND InternalCode = N'INVITED');
IF @PsActive IS NULL OR @PsInvited IS NULL OR @EtPortalUser IS NULL
    THROW 51011, N'Falta algún valor de catálogo del portal (PortalUserStatus ACTIVE/INVITED, EntityType PORTAL_USER). Corra db-update antes. No se tocó nada.', 1;

CREATE TABLE #Portal (Orden INT NOT NULL, Email NVARCHAR(256) COLLATE DATABASE_DEFAULT NOT NULL PRIMARY KEY, FullName NVARCHAR(150) COLLATE DATABASE_DEFAULT NOT NULL, UserId INT NULL);
INSERT #Portal (Orden, Email, FullName) VALUES
 (1, N'teikem+prueba-portal-farm1@cerevelo.com',        N'PRUEBA Portal FARM 1'),
 (2, N'teikem+prueba-portal-int1@cerevelo.com',         N'PRUEBA Portal INT 1'),
 (3, N'teikem+prueba-portal-lectura@cerevelo.com',      N'PRUEBA Portal Lectura FARM 1'),
 (4, N'teikem+prueba-portal-dos-clientes@cerevelo.com', N'PRUEBA Portal Dos clientes');
CREATE TABLE #PortalAcc (Email NVARCHAR(256) COLLATE DATABASE_DEFAULT NOT NULL, ClientName NVARCHAR(100) COLLATE DATABASE_DEFAULT NOT NULL, RoleCode NVARCHAR(40) COLLATE DATABASE_DEFAULT NOT NULL,
                         ClientId INT NULL, RoleId INT NULL, PortalUserId INT NULL, PRIMARY KEY (Email, ClientName));
INSERT #PortalAcc (Email, ClientName, RoleCode) VALUES
 (N'teikem+prueba-portal-farm1@cerevelo.com',        N'PRUEBA-FARM 1', N'CLIENT_ADMIN'),
 (N'teikem+prueba-portal-int1@cerevelo.com',         N'PRUEBA-INT 1',  N'CLIENT_ADMIN'),
 (N'teikem+prueba-portal-lectura@cerevelo.com',      N'PRUEBA-FARM 1', N'CLIENT_READONLY'),
 (N'teikem+prueba-portal-dos-clientes@cerevelo.com', N'PRUEBA-FARM 1', N'CLIENT_OPERATOR'),
 (N'teikem+prueba-portal-dos-clientes@cerevelo.com', N'PRUEBA-INT 1',  N'CLIENT_OPERATOR');
UPDATE a SET ClientId = c.ClientId, RoleId = r.LookupCodeId
  FROM #PortalAcc a LEFT JOIN dbo.Client c ON c.TenantId = @TenantId AND c.Name = a.ClientName
  LEFT JOIN dbo.LookupCode r ON r.Entity = N'PortalRole' AND r.InternalCode = a.RoleCode AND r.TenantId IS NULL;
IF EXISTS (SELECT 1 FROM #PortalAcc WHERE ClientId IS NULL OR RoleId IS NULL)
    THROW 51012, N'Falta un cliente PRUEBA-* o un rol de portal (CLIENT_ADMIN/CLIENT_OPERATOR/CLIENT_READONLY). No se tocó nada.', 1;

-- Un correo teikem+prueba-portal-* que ya sea de personal, de servicio o de chofer: se detiene (no se le cambia el tipo a nadie).
IF EXISTS (SELECT 1 FROM #Portal p JOIN dbo.AspNetUsers a ON a.NormalizedEmail = UPPER(p.Email) OR a.NormalizedUserName = UPPER(p.Email)
            WHERE ISNULL(a.UserKindLookupId, 0) <> @KindPortal)
    THROW 51010, N'Uno de los correos teikem+prueba-portal-* ya existe como usuario del personal, de servicio o chofer. Revíselo a mano. No se tocó nada.', 1;

INSERT dbo.AspNetUsers (UserName, NormalizedUserName, Email, NormalizedEmail, EmailConfirmed, PasswordHash, SecurityStamp, ConcurrencyStamp,
                        PhoneNumberConfirmed, TwoFactorEnabled, LockoutEnabled, AccessFailedCount, FullName, DefaultTenantId, UserKindLookupId,
                        IsActive, CreatedAtUtc, IsPlatformAdmin, OnboardingRequired, MustChangePassword, EmailVerifiedUtc, LockoutLevel)
SELECT p.Email, UPPER(p.Email), p.Email, UPPER(p.Email), 1, @HashGenerico, UPPER(REPLACE(CAST(NEWID() AS NVARCHAR(36)), N'-', N'')), CAST(NEWID() AS NVARCHAR(36)),
       0, 0, 1, 0, p.FullName, @TenantId, @KindPortal, 1, @Ahora, 0, 0, 0, @Ahora, 0
  FROM #Portal p
 WHERE NOT EXISTS (SELECT 1 FROM dbo.AspNetUsers a WHERE a.NormalizedEmail = UPPER(p.Email) OR a.NormalizedUserName = UPPER(p.Email));
DECLARE @PortalCuentasCreadas INT = @@ROWCOUNT;
UPDATE p SET UserId = a.Id FROM #Portal p JOIN dbo.AspNetUsers a ON a.NormalizedEmail = UPPER(p.Email);

-- Cada corrida los deja igual: contraseña genérica, activos, sin bloqueo, sin primer ingreso, sin cambio de contraseña.
-- (TwoFactorEnabled y la inscripción del segundo paso NO se tocan: lo que la persona ya inscribió se conserva.)
UPDATE a SET UserName = p.Email, NormalizedUserName = UPPER(p.Email), Email = p.Email, NormalizedEmail = UPPER(p.Email),
             FullName = p.FullName, EmailConfirmed = 1, EmailVerifiedUtc = ISNULL(a.EmailVerifiedUtc, @Ahora),
             PasswordHash = @HashGenerico, PreviousPasswordHash = NULL, TempPasswordExpiresUtc = NULL,
             PreviousOnboardingRequired = NULL, PreviousMustChangePassword = NULL,
             SecurityStamp = CASE WHEN ISNULL(a.PasswordHash, N'') = @HashGenerico THEN a.SecurityStamp ELSE UPPER(REPLACE(CAST(NEWID() AS NVARCHAR(36)), N'-', N'')) END,
             LockoutEnabled = 1, LockoutEnd = NULL, AccessFailedCount = 0, LockoutLevel = 0, LockoutLevelAtUtc = NULL,
             IsActive = 1, IsPlatformAdmin = 0, OnboardingRequired = 0, MustChangePassword = 0,
             DefaultTenantId = @TenantId, UserKindLookupId = @KindPortal
  FROM dbo.AspNetUsers a JOIN #Portal p ON p.UserId = a.Id;
-- Una cuenta de portal nunca lleva membresía de personal (UserTenant): si alguien se la dio a mano, se avisa en el informe.

-- Un acceso (PortalUser) por cliente: ACTIVO, con su rol, sin consignatario (LocationId NULL)
INSERT dbo.PortalUser (TenantId, ClientId, UserId, Email, FullName, RoleLookupId, StatusCodeId, IsActive, LocationId)
SELECT @TenantId, a.ClientId, p.UserId, p.Email, p.FullName, a.RoleId, @PsActive, 1, NULL
  FROM #PortalAcc a JOIN #Portal p ON p.Email = a.Email
 WHERE NOT EXISTS (SELECT 1 FROM dbo.PortalUser x WHERE x.TenantId = @TenantId AND x.ClientId = a.ClientId AND x.Email = a.Email);
DECLARE @PortalAccesosCreados INT = @@ROWCOUNT;
UPDATE a SET PortalUserId = x.PortalUserId FROM #PortalAcc a JOIN dbo.PortalUser x ON x.TenantId = @TenantId AND x.ClientId = a.ClientId AND x.Email = a.Email;
-- historial de estatus como lo escribe StatusService: sin estatus → INVITED → ACTIVE (solo a los accesos que no lo tienen); y los que no están ACTIVOS pasan a ACTIVO
INSERT dbo.EntityStatusHistory (TenantId, EntityTypeLookupId, EntityId, FromStatusCodeId, ToStatusCodeId, Comment, ChangedAtUtc, ChangedBy)
SELECT @TenantId, @EtPortalUser, a.PortalUserId, NULL, @PsInvited, N'Script de datos de prueba', @Ahora, @AdminPruebaId FROM #PortalAcc a
 WHERE NOT EXISTS (SELECT 1 FROM dbo.EntityStatusHistory h WHERE h.TenantId = @TenantId AND h.EntityTypeLookupId = @EtPortalUser AND h.EntityId = a.PortalUserId);
INSERT dbo.EntityStatusHistory (TenantId, EntityTypeLookupId, EntityId, FromStatusCodeId, ToStatusCodeId, Comment, ChangedAtUtc, ChangedBy)
SELECT @TenantId, @EtPortalUser, x.PortalUserId, x.StatusCodeId, @PsActive, N'Script de datos de prueba', DATEADD(MILLISECOND, 1, @Ahora), @AdminPruebaId
  FROM #PortalAcc a JOIN dbo.PortalUser x ON x.PortalUserId = a.PortalUserId WHERE x.StatusCodeId <> @PsActive OR x.IsActive = 0
UNION ALL
SELECT @TenantId, @EtPortalUser, a.PortalUserId, @PsInvited, @PsActive, N'Script de datos de prueba', DATEADD(MILLISECOND, 1, @Ahora), @AdminPruebaId
  FROM #PortalAcc a JOIN dbo.PortalUser x ON x.PortalUserId = a.PortalUserId
 WHERE x.StatusCodeId = @PsActive AND x.IsActive = 1
   AND NOT EXISTS (SELECT 1 FROM dbo.EntityStatusHistory h WHERE h.TenantId = @TenantId AND h.EntityTypeLookupId = @EtPortalUser AND h.EntityId = a.PortalUserId AND h.ToStatusCodeId = @PsActive);
-- cada corrida los deja con el rol de la tabla, activos y sin consignatario
UPDATE x SET RoleLookupId = a.RoleId, StatusCodeId = @PsActive, IsActive = 1, LocationId = NULL, FullName = p.FullName, UserId = p.UserId
  FROM dbo.PortalUser x JOIN #PortalAcc a ON a.PortalUserId = x.PortalUserId JOIN #Portal p ON p.Email = a.Email;

-- ---------------------------------------------------------------------------------------------------------------------
-- E. Correos de TODOS los clientes (todas las compañías) → teikem+cliente-<nombre>@cerevelo.com
--    <nombre> = nombre del cliente en minúsculas, sin acentos, solo letras, números y guiones. Si el cliente tiene varios
--    correos: -2, -3…; si dos clientes dan el mismo resultado: se agrega el id del cliente. Lo que ya termina en
--    @cerevelo.com no se toca (por eso volver a correr no cambia nada). No se toca al personal (staff).
-- ---------------------------------------------------------------------------------------------------------------------
CREATE TABLE #Slug (ClientId INT NOT NULL PRIMARY KEY, Slug NVARCHAR(400) COLLATE DATABASE_DEFAULT NOT NULL);
INSERT #Slug (ClientId, Slug)
SELECT ClientId, TRANSLATE(LOWER(LTRIM(RTRIM(Name))) COLLATE Latin1_General_BIN2,
                           N'áàäâãåéèëêíìïîóòöôõúùüûñçý', N'aaaaaaeeeeiiiiooooouuuuncy')
  FROM dbo.Client;
WHILE 1 = 1   -- todo lo que no sea letra o número pasa a guion
BEGIN
    UPDATE #Slug SET Slug = STUFF(Slug, PATINDEX(N'%[^a-z0-9-]%', Slug COLLATE Latin1_General_BIN2), 1, N'-')
     WHERE PATINDEX(N'%[^a-z0-9-]%', Slug COLLATE Latin1_General_BIN2) > 0;
    IF @@ROWCOUNT = 0 BREAK;
END
WHILE 1 = 1   -- guiones seguidos → uno
BEGIN
    UPDATE #Slug SET Slug = REPLACE(Slug, N'--', N'-') WHERE Slug LIKE N'%--%';
    IF @@ROWCOUNT = 0 BREAK;
END
UPDATE #Slug SET Slug = LEFT(Slug, 36);                       -- la parte local del correo no pasa de 64 caracteres
WHILE 1 = 1   -- sin guion al principio ni al final
BEGIN
    UPDATE #Slug SET Slug = CASE WHEN LEFT(Slug, 1) = N'-' THEN STUFF(Slug, 1, 1, N'') ELSE LEFT(Slug, LEN(Slug) - 1) END
     WHERE Slug LIKE N'-%' OR Slug LIKE N'%-';
    IF @@ROWCOUNT = 0 BREAK;
END
UPDATE #Slug SET Slug = N'id-' + CAST(ClientId AS NVARCHAR(12)) WHERE Slug = N'';
UPDATE s SET Slug = s.Slug + N'-' + CAST(s.ClientId AS NVARCHAR(12))    -- dos clientes con el mismo nombre: se distinguen por id
  FROM #Slug s WHERE EXISTS (SELECT 1 FROM #Slug o WHERE o.Slug = s.Slug AND o.ClientId <> s.ClientId);

-- A qué cliente pertenece cada punto de contacto de tipo correo: del cliente, de un contacto del cliente, de una dirección
-- (consignatario) del cliente o de un usuario del portal del cliente. Los de otros dueños (personal, proveedores…) no entran.
CREATE TABLE #CpOwner (ContactPointId INT NOT NULL PRIMARY KEY, ClientId INT NOT NULL);
INSERT #CpOwner (ContactPointId, ClientId)
SELECT cp.ContactPointId, COALESCE(c.ClientId, cc.ClientId, l.ClientId, pu.ClientId)
  FROM dbo.ContactPoint cp
  JOIN dbo.LookupCode ct ON ct.LookupCodeId = cp.ContactTypeLookupId AND ct.Entity = N'ContactType' AND ct.InternalCode = N'EMAIL'
  LEFT JOIN dbo.Client c         ON cp.OwnerEntityLookupId = @EtClient     AND c.ClientId = cp.OwnerId
  LEFT JOIN dbo.ClientContact cc ON cp.OwnerEntityLookupId = @EtContact    AND cc.ClientContactId = cp.OwnerId
  LEFT JOIN dbo.Location l       ON cp.OwnerEntityLookupId = @EtLocation   AND l.LocationId = cp.OwnerId AND l.ClientId IS NOT NULL
  LEFT JOIN dbo.PortalUser pu    ON cp.OwnerEntityLookupId = @EtPortalUser AND pu.PortalUserId = cp.OwnerId
 WHERE COALESCE(c.ClientId, cc.ClientId, l.ClientId, pu.ClientId) IS NOT NULL;

-- Correos sueltos de ClientNotificationSetting.ExtraEmails (lista separada por coma, punto y coma o espacios)
CREATE TABLE #Tok (ClientNotificationSettingId INT NOT NULL, ClientId INT NOT NULL, Email NVARCHAR(400) COLLATE DATABASE_DEFAULT NOT NULL);
INSERT #Tok (ClientNotificationSettingId, ClientId, Email)
SELECT s.ClientNotificationSettingId, s.ClientId, LTRIM(RTRIM(x.value))
  FROM dbo.ClientNotificationSetting s
 CROSS APPLY STRING_SPLIT(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(s.ExtraEmails, N';', N','), CHAR(13), N','), CHAR(10), N','), CHAR(9), N','), N' ', N','), N',') x
 WHERE s.ExtraEmails IS NOT NULL AND LTRIM(RTRIM(x.value)) <> N'';

-- Todas las parejas (cliente, correo) que existen hoy. Prioridad = orden en que se numeran los correos de un cliente.
CREATE TABLE #Src (Prioridad TINYINT NOT NULL, ClientId INT NOT NULL, Email NVARCHAR(400) COLLATE DATABASE_DEFAULT NOT NULL);
INSERT #Src SELECT CASE WHEN cp.OwnerEntityLookupId = @EtClient AND cp.IsPrimary = 1 THEN 1 WHEN cp.OwnerEntityLookupId = @EtClient THEN 2
                        WHEN cp.OwnerEntityLookupId = @EtContact THEN 3 ELSE 6 END, o.ClientId, LTRIM(RTRIM(cp.Value))
              FROM #CpOwner o JOIN dbo.ContactPoint cp ON cp.ContactPointId = o.ContactPointId;
INSERT #Src SELECT 4, pu.ClientId, LTRIM(RTRIM(pu.Email)) FROM dbo.PortalUser pu;
INSERT #Src SELECT 4, pu.ClientId, LTRIM(RTRIM(a.Email))                               -- cuenta del portal (cliente o consignatario)
              FROM dbo.AspNetUsers a
              JOIN dbo.PortalUser pu ON pu.PortalUserId = (SELECT MIN(p2.PortalUserId) FROM dbo.PortalUser p2 WHERE p2.UserId = a.Id)
             WHERE a.UserKindLookupId = @KindPortal AND a.Email IS NOT NULL;
INSERT #Src SELECT 5, ClientId, Email FROM #Tok;
INSERT #Src SELECT 7, ClientId, LTRIM(RTRIM(Contact)) FROM dbo.ConsigneeNoticeConsent WHERE Channel = 'EMAIL';
INSERT #Src SELECT 7, ClientId, LTRIM(RTRIM(Contact)) FROM dbo.ConsigneeNotice WHERE Channel = 'EMAIL';
INSERT #Src SELECT 8, n.ClientId, LTRIM(RTRIM(d.Recipient)) FROM dbo.ClientNotificationDelivery d
              JOIN dbo.ClientNotification n ON n.ClientNotificationId = d.ClientNotificationId WHERE d.Channel = N'EMAIL';
DELETE FROM #Src WHERE Email = N'';

-- Mapa (cliente, correo viejo) → correo nuevo
CREATE TABLE #Map (ClientId INT NOT NULL, OldEmail NVARCHAR(400) COLLATE DATABASE_DEFAULT NOT NULL, NewEmail NVARCHAR(400) COLLATE DATABASE_DEFAULT NOT NULL);
;WITH pend AS (
    SELECT ClientId, Email, MIN(Prioridad) AS Prioridad FROM #Src WHERE Email NOT LIKE N'%@cerevelo.com' GROUP BY ClientId, Email
), ya AS (   -- correos ya convertidos de ese cliente (corridas anteriores): la numeración sigue después de ellos
    SELECT ClientId, COUNT(DISTINCT Email) AS N FROM #Src WHERE Email LIKE N'teikem+cliente-%@cerevelo.com' GROUP BY ClientId
), num AS (
    SELECT p.ClientId, p.Email, ISNULL(y.N, 0) + ROW_NUMBER() OVER (PARTITION BY p.ClientId ORDER BY p.Prioridad, p.Email) AS Num
      FROM pend p LEFT JOIN ya y ON y.ClientId = p.ClientId
)
INSERT #Map (ClientId, OldEmail, NewEmail)
SELECT n.ClientId, n.Email,
       N'teikem+cliente-' + s.Slug + CASE WHEN n.Num = 1 THEN N'' ELSE N'-' + CAST(n.Num AS NVARCHAR(10)) END + N'@cerevelo.com'
  FROM num n JOIN #Slug s ON s.ClientId = n.ClientId;
-- si aun así un correo nuevo coincide con el de OTRO cliente (p. ej. el 2.º correo de «Farmacia» y el cliente «Farmacia 2»), lleva el id
UPDATE m SET NewEmail = REPLACE(m.NewEmail, N'@cerevelo.com', N'-' + CAST(m.ClientId AS NVARCHAR(12)) + N'@cerevelo.com')
  FROM #Map m
 WHERE EXISTS (SELECT 1 FROM #Map o WHERE o.NewEmail = m.NewEmail AND o.ClientId <> m.ClientId)
    OR EXISTS (SELECT 1 FROM #Src s WHERE s.Email = m.NewEmail AND s.ClientId <> m.ClientId);

DECLARE @cCp INT = 0, @cPortal INT = 0, @cCuentas INT = 0, @cExtra INT = 0, @cConsent INT = 0, @cNotice INT = 0, @cDelivery INT = 0;

-- E.1 ContactPoint (cliente, contactos del cliente, direcciones/consignatarios del cliente, usuarios del portal)
UPDATE cp SET Value = m.NewEmail
  FROM dbo.ContactPoint cp JOIN #CpOwner o ON o.ContactPointId = cp.ContactPointId
  JOIN #Map m ON m.ClientId = o.ClientId AND m.OldEmail = LTRIM(RTRIM(cp.Value));
SET @cCp = @@ROWCOUNT;

-- E.2 Cuentas del portal del cliente y de consignatarios (AspNetUsers de tipo PORTAL). El personal no se toca.
CREATE TABLE #UserNew (UserId INT NOT NULL PRIMARY KEY, NewEmail NVARCHAR(400) COLLATE DATABASE_DEFAULT NOT NULL);
INSERT #UserNew (UserId, NewEmail)
SELECT a.Id, ISNULL(m.NewEmail, N'teikem+cliente-usuario-' + CAST(a.Id AS NVARCHAR(12)) + N'@cerevelo.com')
  FROM dbo.AspNetUsers a
  LEFT JOIN dbo.PortalUser pu ON pu.PortalUserId = (SELECT MIN(p2.PortalUserId) FROM dbo.PortalUser p2 WHERE p2.UserId = a.Id)
  LEFT JOIN #Map m ON m.ClientId = pu.ClientId AND m.OldEmail = LTRIM(RTRIM(a.Email))
 WHERE a.UserKindLookupId = @KindPortal
   AND (ISNULL(a.Email, N'') NOT LIKE N'%@cerevelo.com' OR ISNULL(a.UserName, N'') NOT LIKE N'%@cerevelo.com');
-- el nombre de usuario es único en toda la base: si chocara, lleva el id del usuario
UPDATE n SET NewEmail = REPLACE(n.NewEmail, N'@cerevelo.com', N'-u' + CAST(n.UserId AS NVARCHAR(12)) + N'@cerevelo.com')
  FROM #UserNew n
 WHERE EXISTS (SELECT 1 FROM #UserNew o WHERE o.NewEmail = n.NewEmail AND o.UserId <> n.UserId)
    OR EXISTS (SELECT 1 FROM dbo.AspNetUsers a WHERE a.Id <> n.UserId AND (a.NormalizedUserName = UPPER(n.NewEmail) OR a.NormalizedEmail = UPPER(n.NewEmail)));
UPDATE a SET Email = n.NewEmail, NormalizedEmail = UPPER(n.NewEmail), UserName = n.NewEmail, NormalizedUserName = UPPER(n.NewEmail)
  FROM dbo.AspNetUsers a JOIN #UserNew n ON n.UserId = a.Id;
SET @cCuentas = @@ROWCOUNT;

-- E.3 PortalUser.Email (acceso al portal por cliente; incluye a los consignatarios)
UPDATE pu SET Email = m.NewEmail
  FROM dbo.PortalUser pu JOIN #Map m ON m.ClientId = pu.ClientId AND m.OldEmail = LTRIM(RTRIM(pu.Email));
SET @cPortal = @@ROWCOUNT;

-- E.4 ClientNotificationSetting.ExtraEmails (se rearma la lista)
UPDATE s SET ExtraEmails = x.Lista
  FROM dbo.ClientNotificationSetting s
  JOIN (SELECT t.ClientNotificationSettingId, STRING_AGG(CAST(ISNULL(m.NewEmail, t.Email) AS NVARCHAR(MAX)), N', ') AS Lista
          FROM (SELECT DISTINCT ClientNotificationSettingId, ClientId, Email FROM #Tok) t
          LEFT JOIN #Map m ON m.ClientId = t.ClientId AND m.OldEmail = t.Email
         GROUP BY t.ClientNotificationSettingId
        HAVING SUM(CASE WHEN m.NewEmail IS NOT NULL THEN 1 ELSE 0 END) > 0) x ON x.ClientNotificationSettingId = s.ClientNotificationSettingId;
SET @cExtra = @@ROWCOUNT;

-- E.5 Avisos al consignatario: consentimientos y cola/historial de avisos (canal correo)
UPDATE c SET Contact = m.NewEmail FROM dbo.ConsigneeNoticeConsent c JOIN #Map m ON m.ClientId = c.ClientId AND m.OldEmail = LTRIM(RTRIM(c.Contact)) WHERE c.Channel = 'EMAIL';
SET @cConsent = @@ROWCOUNT;
UPDATE c SET Contact = m.NewEmail FROM dbo.ConsigneeNotice c JOIN #Map m ON m.ClientId = c.ClientId AND m.OldEmail = LTRIM(RTRIM(c.Contact)) WHERE c.Channel = 'EMAIL';
SET @cNotice = @@ROWCOUNT;

-- E.6 Avisos al cliente: entregas por correo (las pendientes saldrían a la dirección vieja)
UPDATE d SET Recipient = m.NewEmail
  FROM dbo.ClientNotificationDelivery d JOIN dbo.ClientNotification n ON n.ClientNotificationId = d.ClientNotificationId
  JOIN #Map m ON m.ClientId = n.ClientId AND m.OldEmail = LTRIM(RTRIM(d.Recipient))
 WHERE d.Channel = N'EMAIL';
SET @cDelivery = @@ROWCOUNT;

-- Comprobación: no debe quedar ningún correo de cliente fuera de @cerevelo.com
DECLARE @Quedan INT =
    (SELECT COUNT(*) FROM dbo.ContactPoint cp JOIN #CpOwner o ON o.ContactPointId = cp.ContactPointId WHERE LTRIM(RTRIM(cp.Value)) NOT LIKE N'%@cerevelo.com')
  + (SELECT COUNT(*) FROM dbo.PortalUser WHERE LTRIM(RTRIM(Email)) NOT LIKE N'%@cerevelo.com')
  + (SELECT COUNT(*) FROM dbo.AspNetUsers WHERE UserKindLookupId = @KindPortal AND (ISNULL(Email, N'') NOT LIKE N'%@cerevelo.com' OR ISNULL(UserName, N'') NOT LIKE N'%@cerevelo.com'))
  + (SELECT COUNT(*) FROM dbo.ClientNotificationSetting s
      CROSS APPLY STRING_SPLIT(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(s.ExtraEmails, N';', N','), CHAR(13), N','), CHAR(10), N','), CHAR(9), N','), N' ', N','), N',') x
      WHERE s.ExtraEmails IS NOT NULL AND LTRIM(RTRIM(x.value)) <> N'' AND LTRIM(RTRIM(x.value)) NOT LIKE N'%@cerevelo.com')
  + (SELECT COUNT(*) FROM dbo.ConsigneeNoticeConsent WHERE Channel = 'EMAIL' AND LTRIM(RTRIM(Contact)) NOT LIKE N'%@cerevelo.com')
  + (SELECT COUNT(*) FROM dbo.ConsigneeNotice WHERE Channel = 'EMAIL' AND LTRIM(RTRIM(Contact)) NOT LIKE N'%@cerevelo.com')
  + (SELECT COUNT(*) FROM dbo.ClientNotificationDelivery WHERE Channel = N'EMAIL' AND LTRIM(RTRIM(Recipient)) NOT LIKE N'%@cerevelo.com');
IF @Quedan > 0
BEGIN
    SET @msg = N'Quedaron ' + CAST(@Quedan AS NVARCHAR(12)) + N' correos de clientes fuera de @cerevelo.com: algo no se pudo convertir. Se deshizo todo; no se tocó nada.';
    THROW 51009, @msg, 1;
END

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
    THROW 51020, N'Falta algún valor de catálogo para la tarifa de prueba (ContractStatus ACTIVE, BASE_FREIGHT, PER_SHIPMENT, FIXED, STANDARD, BOX). Corra db-update antes. No se tocó nada.', 1;
DECLARE @HoyTarifa DATE = CAST(@Ahora AS DATE), @DesdeTarifa DATE = DATEFROMPARTS(YEAR(@Ahora), 1, 1);
INSERT dbo.Contract (TenantId, ClientId, ContractNumber, Title, StartDate, EndDate, StatusCodeId, AutoRenew, IsActive, BillPerService)
SELECT @TenantId, c.ClientId, N'PRUEBA-TARIFA-' + CAST(c.ClientId AS NVARCHAR(12)), N'PRUEBA: tarifa para empacar', @DesdeTarifa, NULL, @CtActivo, 0, 1, 1
  FROM dbo.Client c
 WHERE c.TenantId = @TenantId AND c.IsActive = 1 AND c.Name LIKE N'PRUEBA-%'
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
-- I. Tasa de IVU. Sin ninguna tasa y sin tasa por omisión no se puede guardar una venta gravable («Escoja la tasa por omisión
--    en Impuestos → Reglas.»). Si la compañía NO tiene ninguna tasa, se crea «IVU» (Estatal 10.5 % + Municipal 1 % = 11.5 %,
--    vigente desde el 1 de enero) y se deja por omisión. Si ya tiene tasas, no se toca ninguna; si no tiene tasa por omisión,
--    solo se escoge «IVU» cuando existe.
-- ---------------------------------------------------------------------------------------------------------------------
DECLARE @IvuCreada BIT = 0;
IF NOT EXISTS (SELECT 1 FROM dbo.TaxRate WHERE TenantId = @TenantId)
BEGIN
    INSERT dbo.TaxRate (TenantId, Code, Name, [Percent], EffectiveFrom) VALUES (@TenantId, N'IVU', N'IVU', 11.5, DATEFROMPARTS(YEAR(@Ahora), 1, 1));
    DECLARE @IvuId INT = SCOPE_IDENTITY();
    INSERT dbo.TaxRateComponent (TenantId, TaxRateId, Code, Name, [Percent], SortOrder) VALUES
        (@TenantId, @IvuId, N'STATE', N'Estatal', 10.5, 0), (@TenantId, @IvuId, N'CITY', N'Municipal', 1, 1);
    SET @IvuCreada = 1;
END
IF NOT EXISTS (SELECT 1 FROM dbo.TenantTaxSetting WHERE TenantId = @TenantId)
   AND EXISTS (SELECT 1 FROM dbo.TaxRate WHERE TenantId = @TenantId AND Code = N'IVU')
    INSERT dbo.TenantTaxSetting (TenantId, PricesIncludeTax, RoundingMode, DefaultRateCode) VALUES (@TenantId, 0, N'LINE', N'IVU');
ELSE
    UPDATE dbo.TenantTaxSetting SET DefaultRateCode = N'IVU', UpdatedAtUtc = @Ahora
     WHERE TenantId = @TenantId AND DefaultRateCode IS NULL AND EXISTS (SELECT 1 FROM dbo.TaxRate WHERE TenantId = @TenantId AND Code = N'IVU');
PRINT N'Tasa de IVU: ' + CASE WHEN @IvuCreada = 1 THEN N'se creó «IVU» (10.5 % + 1 %) y quedó por omisión.' ELSE N'la compañía ya tenía tasas; no se tocó ninguna.' END;

-- ---------------------------------------------------------------------------------------------------------------------
-- L. Términos de uso aceptados por los usuarios de prueba (si no, el API responde 403 «legal_acceptance_required» a todo
--    hasta que cada uno los acepte en pantalla). Se deja aceptada la versión vigente: la más reciente que ya aceptó alguien
--    en esta base (si nadie ha aceptado ninguna, 2026-10-21.1). Solo para los usuarios teikem+prueba-* (personal y portal).
-- ---------------------------------------------------------------------------------------------------------------------
DECLARE @VerLegal NVARCHAR(40) = ISNULL((SELECT TOP 1 Version FROM dbo.LegalAcceptance ORDER BY AcceptedAtUtc DESC), N'2026-10-21.1');
INSERT dbo.LegalAcceptance (UserId, Version, Lang, IpAddress, UserAgent, AcceptedAtUtc)
SELECT x.UserId, @VerLegal, N'es', NULL, N'script de datos de prueba', @Ahora
  FROM (SELECT UserId FROM #Usuarios UNION SELECT UserId FROM #Portal) x
 WHERE NOT EXISTS (SELECT 1 FROM dbo.LegalAcceptance l WHERE l.UserId = x.UserId AND l.Version = @VerLegal);
DECLARE @NUsuariosLegal INT = (SELECT COUNT(*) FROM #Usuarios) + (SELECT COUNT(*) FROM #Portal);
PRINT N'Términos de uso: aceptados (versión ' + @VerLegal + N') para ' + CAST(@NUsuariosLegal AS NVARCHAR(12)) + N' usuarios de prueba (personal y portal).';

COMMIT;

-- ---------------------------------------------------------------------------------------------------------------------
-- F. Informe
-- ---------------------------------------------------------------------------------------------------------------------
PRINT N'';
PRINT N'=== preparar-datos-libreto: LISTO en la base ' + DB_NAME() + N' (compañía Advance Solutions, TenantId ' + CAST(@TenantId AS NVARCHAR(12)) + N') ===';
PRINT N'Usuarios de prueba del personal: ' + CAST(@UsuariosCreados AS NVARCHAR(12)) + N' creados, ' + CAST(9 - @UsuariosCreados AS NVARCHAR(12)) + N' ya existían (contraseña genérica restablecida en los 9).';
PRINT N'Usuarios de prueba del PORTAL: ' + CAST(@PortalCuentasCreadas AS NVARCHAR(12)) + N' cuentas creadas, ' + CAST(4 - @PortalCuentasCreadas AS NVARCHAR(12)) + N' ya existían; ' + CAST(@PortalAccesosCreados AS NVARCHAR(12)) + N' accesos (cliente + rol) creados de 5 (contraseña genérica restablecida en los 4).';
PRINT N'Roles: ' + CAST(@RolesClonados AS NVARCHAR(12)) + N' clonados de plantilla, ' + CAST(@RolesPruebaCreados AS NVARCHAR(12)) + N' roles PRUEBA creados (de 3).';
PRINT N'Clientes PRUEBA-*: ' + CAST(@ClientesCreados AS NVARCHAR(12)) + N' creados, ' + CAST(7 - @ClientesCreados AS NVARCHAR(12)) + N' ya existían.';
PRINT N'Proveedores PRUEBA-*: ' + CAST(@ProveedoresCreados AS NVARCHAR(12)) + N' creados, ' + CAST(2 - @ProveedoresCreados AS NVARCHAR(12)) + N' ya existían.';
PRINT N'Módulos encendidos en esta corrida: ' + CAST(@ModEncendidos AS NVARCHAR(12)) + N' (de 8: los 7 del anexo H.2 y CLIENT_PORTAL).';
PRINT N'Correos de clientes cambiados a teikem+cliente-…@cerevelo.com en esta corrida:';
PRINT N'   puntos de contacto (cliente, contactos, direcciones, portal): ' + CAST(@cCp AS NVARCHAR(12));
PRINT N'   accesos al portal (PortalUser.Email):                         ' + CAST(@cPortal AS NVARCHAR(12));
PRINT N'   cuentas del portal y de consignatarios (AspNetUsers):         ' + CAST(@cCuentas AS NVARCHAR(12));
PRINT N'   listas de correos extra (ClientNotificationSetting):          ' + CAST(@cExtra AS NVARCHAR(12));
PRINT N'   consentimientos de aviso al consignatario:                    ' + CAST(@cConsent AS NVARCHAR(12));
PRINT N'   avisos al consignatario (cola e historial):                   ' + CAST(@cNotice AS NVARCHAR(12));
PRINT N'   entregas de avisos al cliente (cola e historial):             ' + CAST(@cDelivery AS NVARCHAR(12));
PRINT N'   correos de clientes que quedan fuera de @cerevelo.com:        0';

-- Avisos de «con qué se empieza» (solo se informa; nada de esto se cambia)
DECLARE @TenantMfa BIT, @Trigger NVARCHAR(40), @DocNotify BIT;
SELECT @TenantMfa = MfaRequired, @Trigger = SalesBillingTrigger, @DocNotify = DocExpiryNotifyClient FROM dbo.Tenant WHERE TenantId = @TenantId;
PRINT N'';
PRINT N'--- Con qué empieza Advance Solutions (solo informa) ---';
IF @TenantMfa = 1 PRINT N'MFA: la compañía lo EXIGE a todos: cada usuario configura el segundo paso la primera vez que entra. En una base recién restaurada corra antes scripts\pruebas\mfa-reiniciar.sql (TEST y staging) o mfa-apagar.sql (solo desarrollo).'
ELSE PRINT N'MFA: la compañía no lo exige; los usuarios de prueba entran solo con la contraseña.';
PRINT N'Facturación, «Cuándo se factura el producto vendido»: ' + ISNULL(@Trigger, N'(vacío)')
    + CASE WHEN @Trigger = N'ON_DISPATCH' THEN N' = «Al despachar (recoger)»: como pide el libreto.' ELSE N'  ← OJO: el libreto supone ON_DISPATCH («Al despachar (recoger)»).' END;
PRINT N'«Avisar al cliente» de vencimientos de documentos: ' + CASE WHEN @DocNotify = 1 THEN N'ENCENDIDO  ← OJO: el libreto supone apagado.' ELSE N'apagado: como pide el libreto.' END;

DECLARE @Almacenes INT = (SELECT COUNT(*) FROM dbo.Warehouse WHERE TenantId = @TenantId AND IsActive = 1);
PRINT N'Almacenes activos: ' + CAST(@Almacenes AS NVARCHAR(12)) + CASE WHEN @Almacenes = 1 THEN N' (único almacén: como supone el libreto).' ELSE N'  ← OJO: el libreto supone UN solo almacén.' END;
SELECT @msg = STRING_AGG(CAST(x.Linea AS NVARCHAR(MAX)), NCHAR(13) + NCHAR(10))
  FROM (SELECT N'   ' + w.Code + N' «' + w.Name + N'», recepción ' + ISNULL(lc.InternalCode, N'(sin modo)')
               + CASE lc.InternalCode WHEN N'DIRECT' THEN N' = «Directo a posición» (como pide el libreto)'
                                      WHEN N'PUTAWAY' THEN N' = «Con acomodo»  ← OJO: el libreto supone «Directo a posición»; el libreto 3 dice qué cambia' ELSE N'' END
               + N'; posiciones activas: ' + CAST((SELECT COUNT(*) FROM dbo.WarehouseBin b WHERE b.WarehouseId = w.WarehouseId AND b.IsActive = 1) AS NVARCHAR(12)) AS Linea
          FROM dbo.Warehouse w LEFT JOIN dbo.LookupCode lc ON lc.LookupCodeId = w.ReceivingModeLookupId
         WHERE w.TenantId = @TenantId AND w.IsActive = 1) x;
PRINT ISNULL(@msg, N'   (ninguno)  ← OJO: sin almacén no se puede seguir el libreto.');

DECLARE @RateCode VARCHAR(30) = (SELECT DefaultRateCode FROM dbo.TenantTaxSetting WHERE TenantId = @TenantId);
SELECT @msg = STRING_AGG(CAST(x.Linea AS NVARCHAR(MAX)), NCHAR(13) + NCHAR(10))
  FROM (SELECT N'   ' + r.Code + N' «' + r.Name + N'» ' + CAST(CAST(r.[Percent] AS DECIMAL(9, 3)) AS NVARCHAR(20)) + N' % desde ' + CONVERT(NVARCHAR(10), r.EffectiveFrom, 23)
               + N'; componentes: ' + ISNULL((SELECT STRING_AGG(c.Name + N' ' + CAST(CAST(c.[Percent] AS DECIMAL(9, 3)) AS NVARCHAR(20)) + N' %', N', ') WITHIN GROUP (ORDER BY c.SortOrder)
                                                FROM dbo.TaxRateComponent c WHERE c.TaxRateId = r.TaxRateId), N'(ninguno)') AS Linea
          FROM dbo.TaxRate r
         WHERE r.TenantId = @TenantId AND r.Code = @RateCode AND r.EffectiveFrom <= CAST(GETDATE() AS DATE) AND (r.EffectiveTo IS NULL OR r.EffectiveTo >= CAST(GETDATE() AS DATE))) x;
PRINT N'IVU por omisión (el libreto supone estatal 10.5 % + municipal 1 % = 11.5 %): ' + ISNULL(@RateCode, N'(sin tasa por omisión)  ← OJO');
PRINT ISNULL(@msg, N'   (no hay tasa vigente con ese código)  ← OJO');

SELECT @msg = STRING_AGG(CAST(N'   ' + r.EventCode + N' «' + r.Name + N'»' AS NVARCHAR(MAX)), NCHAR(13) + NCHAR(10))
  FROM dbo.NotificationRule r
 WHERE r.TenantId = @TenantId AND r.IsActive = 1 AND r.EventCode LIKE 'SALES[_]%'
   AND EXISTS (SELECT 1 FROM dbo.NotificationRuleChannel ch WHERE ch.NotificationRuleId = r.NotificationRuleId AND ch.Channel = 'EMAIL' AND ch.IsEnabled = 1);
IF @msg IS NULL PRINT N'Reglas de aviso de VENTAS activas con correo: ninguna (como pide el libreto, paso P.6).'
ELSE BEGIN PRINT N'OJO: hay reglas de aviso de VENTAS activas con correo (el libreto pide apagarlas antes de empezar, paso P.6):'; PRINT @msg; END

DECLARE @Categorias INT = (SELECT COUNT(*) FROM dbo.ProductCategory WHERE TenantId = @TenantId AND IsActive = 1);
PRINT N'Categorías de producto activas: ' + CAST(@Categorias AS NVARCHAR(12)) + CASE WHEN @Categorias = 0 THEN N'  ← OJO: el libreto 1 necesita al menos una.' ELSE N'' END;
IF EXISTS (SELECT 1 FROM dbo.ContactPoint cp JOIN #CpOwner o ON o.ContactPointId = cp.ContactPointId
            WHERE o.ClientId = (SELECT ClientId FROM @Clientes WHERE Name = N'PRUEBA-SIN CADENA 1') AND cp.IsActive = 1)
    PRINT N'OJO: PRUEBA-SIN CADENA 1 tiene algún correo activo; el libreto lo necesita SIN correo ni contactos con correo.';
IF EXISTS (SELECT 1 FROM dbo.UserTenant ut JOIN #Usuarios u ON u.UserId = ut.UserId WHERE ut.TenantId <> @TenantId)
    PRINT N'OJO: algún usuario teikem+prueba-* pertenece además a otra compañía (alguien lo agregó a mano). Deberían ser solo de Advance Solutions.';

-- Tablas del informe
SELECT u.Orden AS [#], u.Papel, u.Email AS Correo, u.FullName AS Nombre, r.Name AS Rol,
       CASE WHEN u.Creado = 1 THEN N'creado' ELSE N'ya existía' END AS Estado,
       ISNULL((SELECT STRING_AGG(p.Code, N', ') WITHIN GROUP (ORDER BY p.Code) FROM dbo.UserPermission up JOIN dbo.Permission p ON p.PermissionId = up.PermissionId
                WHERE up.UserId = u.UserId AND up.TenantId = @TenantId), N'—') AS [Permisos extra],
       ISNULL((SELECT STRING_AGG(q.Code, N', ') WITHIN GROUP (ORDER BY q.Code) FROM #Req q
                WHERE q.Papel = u.Papel AND NOT EXISTS (SELECT 1 FROM #Eff e WHERE e.Papel = q.Papel AND e.Code = q.Code)), N'ninguno') AS [Le FALTA (H.3)],
       ISNULL((SELECT STRING_AGG(x.Code, N', ') WITHIN GROUP (ORDER BY x.Code) FROM #No x
                WHERE x.Papel = u.Papel AND EXISTS (SELECT 1 FROM #Eff e WHERE e.Papel = x.Papel AND e.Code = x.Code)), N'ninguno') AS [Tiene y NO debería (H.3)]
  FROM #Usuarios u JOIN dbo.Role r ON r.RoleId = u.RoleId
 ORDER BY u.Orden;

SELECT c.Name AS Cliente, x.Code AS [Código], CASE WHEN x.IsActive = 1 THEN N'activo' ELSE N'INACTIVO' END AS Estado, pt.InternalCode AS [Término],
       ISNULL((SELECT STRING_AGG(cp.Value, N', ') FROM dbo.ContactPoint cp JOIN #CpOwner o ON o.ContactPointId = cp.ContactPointId
                WHERE o.ClientId = c.ClientId AND cp.IsActive = 1), N'(sin correo)') AS Correos
  FROM @Clientes c JOIN dbo.Client x ON x.ClientId = c.ClientId LEFT JOIN dbo.LookupCode pt ON pt.LookupCodeId = x.PaymentTermLookupId
 ORDER BY c.Orden;

SELECT s.Name AS Proveedor, CASE WHEN s.IsActive = 1 THEN N'activo' ELSE N'INACTIVO' END AS Estado
  FROM dbo.Supplier s JOIN @Proveedores p ON p.Name = s.Name WHERE s.TenantId = @TenantId AND s.IsActive = 1 ORDER BY s.Name;

SELECT m.ModuleKey AS [Módulo], CASE WHEN tm.IsEnabled = 1 THEN N'encendido' ELSE N'APAGADO' END AS Estado
  FROM @Modulos m LEFT JOIN dbo.TenantModule tm ON tm.TenantId = @TenantId AND tm.ModuleKey = m.ModuleKey ORDER BY m.ModuleKey;

-- Usuarios del portal del cliente (H.5)
SELECT p.Orden AS [#], p.Email AS Correo, p.FullName AS Nombre, c.Name AS Cliente, r.InternalCode AS [Rol de portal], s.InternalCode AS Estatus,
       CASE WHEN EXISTS (SELECT 1 FROM dbo.UserMfaFactor f WHERE f.UserId = p.UserId AND f.IsActive = 1) THEN N'ya inscrito' ELSE N'se inscribe al entrar' END AS [Segundo paso (MFA)],
       CASE WHEN EXISTS (SELECT 1 FROM dbo.UserTenant ut WHERE ut.UserId = p.UserId) THEN N'OJO: tiene membresía de personal' ELSE N'—' END AS [Observación]
  FROM #Portal p JOIN #PortalAcc a ON a.Email = p.Email JOIN dbo.PortalUser x ON x.PortalUserId = a.PortalUserId
  JOIN dbo.Client c ON c.ClientId = x.ClientId JOIN dbo.LookupCode r ON r.LookupCodeId = x.RoleLookupId JOIN dbo.StatusCode s ON s.StatusCodeId = x.StatusCodeId
 ORDER BY p.Orden, c.Name;

-- App móvil del personal (Advance App, libreto 18): qué puerta ve cada usuario según sus permisos efectivos
SELECT u.Orden AS [#], u.Papel,
       CASE WHEN EXISTS (SELECT 1 FROM #Eff e WHERE e.Papel = u.Papel AND e.Code = N'mobile.use') THEN N'SÍ' ELSE N'NO ENTRA' END AS [Entra (mobile.use)],
       CASE WHEN EXISTS (SELECT 1 FROM #Eff e WHERE e.Papel = u.Papel AND e.Code = N'sales.create') THEN N'Pedidos' ELSE N'—' END AS Pedidos,
       CASE WHEN EXISTS (SELECT 1 FROM #Eff e WHERE e.Papel = u.Papel AND e.Code = N'clients.read') THEN N'Clientes' ELSE N'—' END AS Clientes,
       CASE WHEN EXISTS (SELECT 1 FROM #Eff e WHERE e.Papel = u.Papel AND e.Code = N'locations.read') THEN N'Consignatarios' ELSE N'—' END AS Consignatarios,
       CASE WHEN EXISTS (SELECT 1 FROM #Eff e WHERE e.Papel = u.Papel AND e.Code = N'inventory.view') THEN N'Almacén' ELSE N'—' END AS [Almacén (consulta)],
       CASE WHEN EXISTS (SELECT 1 FROM #Eff e WHERE e.Papel = u.Papel AND e.Code = N'analytics.view') THEN N'Pulso' ELSE N'—' END AS [Pulso del día],
       CASE WHEN EXISTS (SELECT 1 FROM #Eff e WHERE e.Papel = u.Papel AND e.Code = N'pulse.attention') THEN N'Atención' ELSE N'—' END AS [Necesita tu atención]
  FROM #Usuarios u ORDER BY u.Orden;

END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    PRINT N'ERROR: se deshizo todo; la base quedó como estaba.';
    THROW;
END CATCH
GO
SET NOEXEC OFF;
