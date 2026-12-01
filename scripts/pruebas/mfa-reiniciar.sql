-- =====================================================================================================================
-- mfa-reiniciar.sql — para TEST y staging (ambientes expuestos a internet). NUNCA EN PRODUCCIÓN.
--
-- Por qué: el secreto del segundo paso (MFA) de cada usuario se guarda cifrado con una llave que vive en el servidor, no
-- en la base. En una base restaurada en otra máquina (producción → desarrollo → TEST / staging) ningún código coincide y
-- nadie con MFA puede entrar.
--
-- Qué hace: borra la inscripción de MFA de TODOS los usuarios y deja a TODAS las compañías exigiendo MFA. Así cada
-- usuario (los reales y los de prueba) CONFIGURA de nuevo su segundo paso la primera vez que entra en ese ambiente
-- (el sistema le muestra el código QR al entrar) y desde ahí entra con contraseña + código. El ambiente queda protegido.
--
-- Cuándo: en el servidor de TEST o de staging, cada vez que se le restaure una base traída de otra máquina:
--     sqlcmd -S <servidor> -E -C -f 65001 -b -d <base> -i scripts\pruebas\mfa-reiniciar.sql
-- Después, reiniciar el API (reciclar el sitio).
--
-- Se puede correr las veces que haga falta, pero OJO: cada corrida obliga a todos a configurar el MFA otra vez.
-- En desarrollo local, para entrar solo con contraseña, se usa mfa-apagar.sql.
-- =====================================================================================================================
SET NOCOUNT ON;
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
BEGIN TRAN;
DECLARE @Factores INT, @Usuarios INT, @Companias INT;
UPDATE dbo.UserMfaFactor SET IsActive = 0 WHERE IsActive = 1;
SET @Factores = @@ROWCOUNT;
UPDATE dbo.AspNetUsers SET TwoFactorEnabled = 0 WHERE TwoFactorEnabled = 1;
SET @Usuarios = @@ROWCOUNT;
UPDATE dbo.Tenant SET MfaRequired = 1 WHERE MfaRequired = 0 AND IsActive = 1;
SET @Companias = @@ROWCOUNT;
COMMIT;
PRINT N'MFA reiniciado en la base ' + DB_NAME() + N': ' + CAST(@Factores AS NVARCHAR(12)) + N' inscripciones borradas ('
    + CAST(@Usuarios AS NVARCHAR(12)) + N' usuarios lo tenían encendido); ' + CAST(@Companias AS NVARCHAR(12)) + N' compañías pasaron a exigir MFA.';
PRINT N'Cada usuario configura su segundo paso la primera vez que entre. Reinicie el API.';
GO
