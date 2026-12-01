-- =====================================================================================================================
-- mfa-apagar.sql — SOLO para la base de DESARROLLO local. Nunca en TEST, staging ni producción (están expuestos a internet).
--
-- Por qué: el secreto del segundo paso (MFA) de cada usuario se guarda cifrado con una llave que vive en el servidor, no
-- en la base. En una base de producción restaurada en la máquina de desarrollo ningún código coincide y nadie con MFA
-- puede entrar.
--
-- Qué hace: borra la inscripción de MFA de TODOS los usuarios y apaga la exigencia de MFA de todas las compañías y
-- membresías. Todos entran solo con su contraseña.
--
-- Cuándo: en desarrollo, después de restaurar la base de producción y de correr db-update:
--     sqlcmd -S "localhost,1433" -E -C -f 65001 -b -d Teikem -i scripts\pruebas\mfa-apagar.sql
-- Después, reiniciar el API.
--
-- Antes de llevar esa base a TEST o a staging no hay que deshacer nada: allá se corre mfa-reiniciar.sql, que vuelve a
-- exigir MFA a todos.
-- =====================================================================================================================
SET NOCOUNT ON;
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
BEGIN TRAN;
DECLARE @Factores INT, @Companias INT;
UPDATE dbo.UserMfaFactor SET IsActive = 0 WHERE IsActive = 1;
SET @Factores = @@ROWCOUNT;
UPDATE dbo.AspNetUsers SET TwoFactorEnabled = 0 WHERE TwoFactorEnabled = 1;
UPDATE dbo.Tenant SET MfaRequired = 0 WHERE MfaRequired = 1;
SET @Companias = @@ROWCOUNT;
UPDATE dbo.UserTenant SET MfaRequired = 0 WHERE MfaRequired = 1;
COMMIT;
PRINT N'MFA apagado en la base ' + DB_NAME() + N': ' + CAST(@Factores AS NVARCHAR(12)) + N' inscripciones borradas; '
    + CAST(@Companias AS NVARCHAR(12)) + N' compañías dejaron de exigirlo. Todos entran solo con su contraseña. Reinicie el API.';
GO
