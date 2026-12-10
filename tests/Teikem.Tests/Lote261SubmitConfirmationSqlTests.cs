using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Identity;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Teikem.Domain.Constants;
using Teikem.Domain.Identity;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Xunit;
using M = Teikem.Domain.Sales.SalesSubmitReauthModes;

namespace Teikem.Tests;

/// <summary>
/// Lote 261 — la confirmación del envío del pedido contra SQL Server REAL (los tres scripts de producción y el DI real; <see cref="RealOrdersFixture"/>; se omite sin
/// TEIKEM_TEST_SQLSERVER): la sección del lote (dos corridas; columna, DEFAULT y CHECK de la compañía y el CHECK de SubmittedWithAuth con SESSION); ALWAYS igual que antes;
/// WINDOW (primer envío con contraseña y MFA, el siguiente con SESSION sin nada; SESSION fuera de la ventana = 403); SESSION con otro modo = 400; TRUSTED_NETWORK (desde la
/// red solo la contraseña y sin renovar la verificación; desde otra IP contraseña y MFA; las personas excluidas siguen con MFA; con la función apagada, como ALWAYS);
/// GET submit-auth en cada caso; los ajustes de la compañía (guardar, validar, auditar) y la bitácora de seguridad.
/// La red de confianza se enciende o apaga por prueba armando el servicio con sus opciones (el DI real la deja apagada, como producción por omisión). Nunca hay correo.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class Lote261SubmitConfirmationSqlTests(RealOrdersFixture fx)
{
    private const string Marker = "Lote 261: Confirmación del envío del pedido de venta";
    private const string Password = "Clave-Del-Vendedor-2026";
    private const string OfficeIp = "203.0.113.10";
    private const string OtherIp = "198.51.100.7";

    private sealed record Ctx(RealWorld W, int Seller, long Session, byte[]? Secret);

    // ---------------------------------------------------------------- ayudantes

    /// <summary>
    /// Un mundo con el modo dado: un vendedor de la compañía (membresía ACTIVE, rol con sales.view y sales.create, contraseña real, «siempre MFA» si se pide), su sesión y,
    /// si se pide, su TOTP inscrito y confirmado con el flujo real. La red de confianza de la compañía es 203.0.113.0/24 («Oficina»).
    /// </summary>
    private async Task<Ctx> WorldAsync(string name, string? mode, bool mfa = true, bool alwaysMfa = false)
    {
        var w = await fx.NewWorldAsync(name, products: 1);
        var seller = await w.AddUserAsync("vendedor");
        var hash = new PasswordHasher<ApplicationUser>().HashPassword(new ApplicationUser(), Password);
        await w.ExecAsync($"""
            UPDATE dbo.AspNetUsers SET PasswordHash = N'{hash}', LockoutEnabled = 1 WHERE Id = {seller};
            INSERT dbo.UserTenant (UserId, TenantId, IsDefault, StatusCodeId, MfaRequired)
            SELECT {seller}, {w.TenantId}, 1, s.StatusCodeId, {(alwaysMfa ? 1 : 0)} FROM dbo.StatusCode s WHERE s.Entity = N'{StatusDomains.MembershipStatus}' AND s.InternalCode = N'{MembershipStatuses.Active}';
            DECLARE @role INT;
            INSERT dbo.Role (TenantId, Name, IsActive, IsSystem) VALUES ({w.TenantId}, N'Rol vendedor', 1, 0);
            SET @role = SCOPE_IDENTITY();
            INSERT dbo.RolePermission (RoleId, PermissionId) SELECT @role, PermissionId FROM dbo.Permission WHERE Code IN (N'{PermissionCatalog.SalesView}', N'{PermissionCatalog.SalesCreate}');
            INSERT dbo.UserRole (UserId, RoleId, TenantId) VALUES ({seller}, @role, {w.TenantId});
            INSERT dbo.TenantTrustedNetwork (TenantId, Name, Cidr, IsActive) VALUES ({w.TenantId}, N'Oficina', '203.0.113.0/24', 1);
            """);
        if (mode is not null) await w.ExecAsync($"UPDATE dbo.Tenant SET SalesSubmitReauthMode = N'{mode}', Aal2WindowMinutes = 30 WHERE TenantId = {w.TenantId}");
        var session = await w.ScalarAsync<long>($"""
            INSERT dbo.RefreshToken (UserId, TenantId, TokenHash, ExpiresAtUtc) OUTPUT INSERTED.RefreshTokenId
            VALUES ({seller}, {w.TenantId}, N'{Guid.NewGuid():N}', DATEADD(DAY, 30, SYSUTCDATETIME()))
            """);
        byte[]? secret = null;
        if (mfa)
        {
            await using var s = w.Scope(seller, platformAdmin: false);
            var auth = s.Get<AuthService>();
            var enrolled = await auth.EnrollTotpAsync(seller, default);
            secret = TotpService.Base32Decode(enrolled.Secret);
            await auth.ConfirmTotpAsync(seller, new MfaConfirmRequest(Code(secret)), default);
        }
        return new Ctx(w, seller, session, secret);
    }

    private static string Code(byte[] secret) => TotpService.ComputeCode(secret, DateTimeOffset.UtcNow.ToUnixTimeSeconds());

    /// <summary>El servicio del envío como lo arma el API, con la red de confianza encendida o apagada en el servidor (Auth:TrustedNetworks:Enabled) y sin correo.</summary>
    private static SalesDraftService Drafts(RealScope s, bool trustedEnabled)
    {
        var sp = s.Get<IServiceProvider>();
        var noEmail = new NoEmailSender();
        var networks = ActivatorUtilities.CreateInstance<TrustedNetworkService>(sp, Options.Create(new TrustedNetworkOptions { Enabled = trustedEnabled }), noEmail);
        var auth = ActivatorUtilities.CreateInstance<AuthService>(sp, networks, noEmail);
        return ActivatorUtilities.CreateInstance<SalesDraftService>(sp, auth);
    }

    private static RealScope Request(Ctx c, string ip)
    {
        var s = c.W.Scope(c.Seller, platformAdmin: false);
        s.Tenant.IpAddress = ip;   // la IP de la petición, como la pone TenantContextMiddleware
        return s;
    }

    private static async Task<SalesOrderDto> SubmitAsync(Ctx c, Guid order, SalesOrderSubmitRequest req, string ip = OtherIp, bool trustedEnabled = true)
    {
        await using var s = Request(c, ip);
        return await Drafts(s, trustedEnabled).SubmitAsync(order, req, c.Session, default);
    }

    private static async Task<SalesSubmitAuthDto> SubmitAuthAsync(Ctx c, string ip = OtherIp, bool trustedEnabled = true)
    {
        await using var s = Request(c, ip);
        return await Drafts(s, trustedEnabled).GetSubmitAuthAsync(c.Session, default);
    }

    private static async Task<Guid> DraftAsync(Ctx c)
    {
        await using var s = c.W.Scope(c.Seller, platformAdmin: false);
        var d = await s.Get<SalesOrderService>().CreateAsync(new SalesOrderRequest(c.W.WarehousePublicId, c.W.ClientPublicId, ConsigneePublicId: c.W.ConsigneePublicId,
            DeliveryMode: SalesDeliveryModes.Delivery, Lines: new[] { new SalesOrderLineRequest(c.W.Products[0].PublicId, 1m) }), default);
        return d.PublicId;
    }

    private static SalesOrderSubmitRequest Pwd(string? code = null, string password = Password) => new(SalesSubmitAuth.Password, password, code);
    private static readonly SalesOrderSubmitRequest Session = new(SalesSubmitAuth.Session);
    private static readonly SalesOrderSubmitRequest Biometric = new(SalesSubmitAuth.Biometric);

    private static Task<string?> SubmittedWithAsync(Ctx c, Guid order) => c.W.ScalarAsync<string?>($"SELECT SubmittedWithAuth FROM dbo.SalesOrder WHERE PublicId = '{order}'");
    private static Task<DateTime?> SessionAal2Async(Ctx c) => c.W.ScalarAsync<DateTime?>($"SELECT Aal2VerifiedAtUtc FROM dbo.RefreshToken WHERE RefreshTokenId = {c.Session}");

    /// <summary>Los eventos REAUTH del envío (stage sales_submit) del vendedor, en orden: el detalle y la IP de la petición.</summary>
    private static async Task<List<(string Detail, string? Ip)>> SubmitEventsAsync(Ctx c)
    {
        var list = new List<(string, string?)>();
        await using var con = new SqlConnection(c.W.ConnectionString);
        await con.OpenAsync();
        await using var cmd = con.CreateCommand();
        cmd.CommandText = $"""
            SELECT e.DetailJson, e.IpAddress FROM dbo.SecurityEvent e JOIN dbo.LookupCode l ON l.LookupCodeId = e.EventTypeLookupId
            WHERE e.UserId = {c.Seller} AND l.InternalCode = N'{SecurityEventTypes.Reauth}' AND e.DetailJson LIKE N'%sales_submit%' ORDER BY e.SecurityEventId
            """;
        await using var rd = await cmd.ExecuteReaderAsync();
        while (await rd.ReadAsync()) list.Add((rd.GetString(0), rd.IsDBNull(1) ? null : rd.GetString(1)));
        return list;
    }

    private static async Task<string> FieldErrorAsync(Func<Task> act, string field)
    {
        var ex = await Assert.ThrowsAsync<ValidationException>(act);
        Assert.Equal(400, ex.StatusCode);
        Assert.True(ex.Errors!.ContainsKey(field), $"Se esperaba el error en {field}.");
        return ex.Message;
    }

    // ---------------------------------------------------------------- la sección

    [SqlServerFact]
    public async Task The_section_runs_twice_without_changes_and_leaves_the_mode_and_the_session_method()
    {
        var c = await WorldAsync("L261 sección", mode: null, mfa: false);
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección del Lote 261 en logistica-db-update.sql.");
        var batches = Regex.Split(SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal)), @"^\s*GO\s*$", RegexOptions.Multiline)
            .Select(b => b.Trim()).Where(b => Regex.Replace(b, @"/\*.*?\*/", string.Empty, RegexOptions.Singleline).Trim().Length > 0).ToList();
        const string shape = """
            SELECT (SELECT COUNT(*) FROM sys.columns WHERE object_id = OBJECT_ID('dbo.Tenant')) * 1000 + (SELECT COUNT(*) FROM sys.check_constraints
                WHERE parent_object_id IN (OBJECT_ID('dbo.Tenant'), OBJECT_ID('dbo.SalesOrder')))
            """;
        var before = await c.W.ScalarAsync<int>(shape);
        await using (var con = new SqlConnection(c.W.ConnectionString))
        {
            await con.OpenAsync();
            foreach (var _ in new[] { 1, 2 })
                foreach (var batch in batches)
                {
                    await using var cmd = con.CreateCommand();
                    cmd.CommandText = batch;
                    await cmd.ExecuteNonQueryAsync();
                }
        }
        Assert.Equal(before, await c.W.ScalarAsync<int>(shape));
        // la compañía nueva queda en ALWAYS (el DEFAULT) y solo se aceptan los tres modos
        Assert.Equal(M.Always, await c.W.ScalarAsync<string>($"SELECT SalesSubmitReauthMode FROM dbo.Tenant WHERE TenantId = {c.W.TenantId}"));
        Assert.Equal(16, await c.W.ScalarAsync<int>("SELECT CHARACTER_MAXIMUM_LENGTH FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'Tenant' AND COLUMN_NAME = 'SalesSubmitReauthMode'"));
        await Assert.ThrowsAsync<SqlException>(() => c.W.ExecAsync($"UPDATE dbo.Tenant SET SalesSubmitReauthMode = N'NEVER' WHERE TenantId = {c.W.TenantId}"));
        Assert.Contains("SESSION", await c.W.ScalarAsync<string>("SELECT definition FROM sys.check_constraints WHERE name = 'CK_SalesOrder_SubmittedWithAuth'"));
        Assert.DoesNotContain("PIN", await c.W.ScalarAsync<string>("SELECT definition FROM sys.check_constraints WHERE name = 'CK_SalesOrder_SubmittedWithAuth'"));
    }

    // ---------------------------------------------------------------- ALWAYS: como siempre

    [SqlServerFact]
    public async Task Always_asks_the_password_and_the_mfa_on_every_submission_even_from_the_trusted_network()
    {
        var c = await WorldAsync("L261 siempre", mode: null);   // sin configurar: ALWAYS

        var plan = await SubmitAuthAsync(c, OfficeIp);
        Assert.Equal((M.Always, 30, false, (DateTime?)null, true, true, false, false, false, true),
            (plan.Mode, plan.WindowMinutes, plan.SessionVerified, plan.SessionVerifiedUntilUtc, plan.RequiresPassword, plan.RequiresMfaCode, plan.TrustedNetworkSkipsMfa,
                plan.BiometricAllowed, plan.SessionAllowed, plan.TrustedNetworkEnabled));

        var first = await DraftAsync(c);
        Assert.Equal(SalesDraftStepRules.MfaWrong, await FieldErrorAsync(() => SubmitAsync(c, first, Pwd(), OfficeIp), "mfaCode"));   // la red de confianza no cuenta en ALWAYS
        Assert.Equal(SalesDraftStepRules.PasswordWrong, await FieldErrorAsync(() => SubmitAsync(c, first, Pwd(Code(c.Secret!), "equivocada"), OfficeIp), "password"));
        Assert.Equal(1, await c.W.ScalarAsync<int>($"SELECT AccessFailedCount FROM dbo.AspNetUsers WHERE Id = {c.Seller}"));
        var sent = await SubmitAsync(c, first, Pwd(Code(c.Secret!)), OfficeIp);
        Assert.Equal((SalesOrderStatuses.Requested, SalesSubmitAuth.Password), (sent.Status, sent.Terms!.SubmittedWithAuth));
        Assert.Equal(SalesSubmitAuth.Password, await SubmittedWithAsync(c, first));
        Assert.NotNull(await SessionAal2Async(c));   // la contraseña con MFA renueva la verificación de la sesión, como siempre

        // la sesión ya está verificada: la huella vale, pero la contraseña y el MFA se siguen pidiendo y SESSION no se acepta
        plan = await SubmitAuthAsync(c, OfficeIp);
        Assert.Equal((true, true, true, true, false), (plan.SessionVerified, plan.RequiresPassword, plan.RequiresMfaCode, plan.BiometricAllowed, plan.SessionAllowed));
        Assert.NotNull(plan.SessionVerifiedUntilUtc);
        var second = await DraftAsync(c);
        Assert.Equal(SalesSubmitReauthRules.SessionNotAllowed, await FieldErrorAsync(() => SubmitAsync(c, second, Session), "authMethod"));
        Assert.Equal(SalesDraftStepRules.MfaWrong, await FieldErrorAsync(() => SubmitAsync(c, second, Pwd()), "mfaCode"));
        Assert.Equal(SalesOrderStatuses.Draft, await c.W.ScalarAsync<string>($"""
            SELECT s.InternalCode FROM dbo.SalesOrder o JOIN dbo.StatusCode s ON s.StatusCodeId = o.StatusCodeId WHERE o.PublicId = '{second}'
            """));
        var bio = await SubmitAsync(c, second, Biometric);
        Assert.Equal(SalesSubmitAuth.Biometric, bio.Terms!.SubmittedWithAuth);

        var events = await SubmitEventsAsync(c);
        Assert.Equal(2, events.Count);
        Assert.Contains("\"method\":\"PASSWORD\"", events[0].Detail);
        Assert.Contains("\"mode\":\"ALWAYS\"", events[0].Detail);
        Assert.DoesNotContain("mfaSkipped", events[0].Detail);
        Assert.Equal(OfficeIp, events[0].Ip);
        Assert.Contains("\"method\":\"BIOMETRIC\"", events[1].Detail);
    }

    // ---------------------------------------------------------------- Lote 271: MFA apagado en la compañía

    /// <summary>
    /// Lote 271 (pedido de Luis) — con el MFA apagado en la compañía (Tenant.MfaRequired = 0) y en la membresía, el envío con PASSWORD pide SOLO la contraseña aunque el
    /// vendedor tenga TOTP: submit-auth lo dice (RequiresMfaCode = false, CompanyRequiresMfa = false), el código no se verifica, la contraseña equivocada sigue contando para
    /// el bloqueo, no se renueva la verificación de la sesión y la bitácora dice mfaSkipped = company_policy. Con «siempre MFA» en la membresía, el código vuelve.
    /// </summary>
    [SqlServerFact]
    public async Task With_the_mfa_off_in_the_company_the_submission_asks_only_the_password()
    {
        var c = await WorldAsync("L271 sin MFA en la compañía", mode: null);
        await c.W.ExecAsync($"UPDATE dbo.Tenant SET MfaRequired = 0 WHERE TenantId = {c.W.TenantId}");

        var plan = await SubmitAuthAsync(c);
        Assert.Equal((true, false, false, false), (plan.RequiresPassword, plan.RequiresMfaCode, plan.TrustedNetworkSkipsMfa, plan.CompanyRequiresMfa));
        var order = await DraftAsync(c);
        Assert.Equal(SalesDraftStepRules.PasswordWrong, await FieldErrorAsync(() => SubmitAsync(c, order, Pwd(password: "equivocada")), "password"));
        Assert.Equal(1, await c.W.ScalarAsync<int>($"SELECT AccessFailedCount FROM dbo.AspNetUsers WHERE Id = {c.Seller}"));
        var sent = await SubmitAsync(c, order, Pwd());   // sin código
        Assert.Equal((SalesOrderStatuses.Requested, SalesSubmitAuth.Password), (sent.Status, sent.Terms!.SubmittedWithAuth));
        Assert.Null(await SessionAal2Async(c));   // no hubo código: la sesión no queda verificada
        var ev = Assert.Single(await SubmitEventsAsync(c));
        Assert.Contains("\"mfaSkipped\":\"company_policy\"", ev.Detail);

        // «siempre MFA» en la membresía: el código vuelve aunque la compañía lo tenga apagado
        await c.W.ExecAsync($"UPDATE dbo.UserTenant SET MfaRequired = 1 WHERE UserId = {c.Seller} AND TenantId = {c.W.TenantId}");
        plan = await SubmitAuthAsync(c);
        Assert.Equal((true, true, true), (plan.RequiresPassword, plan.RequiresMfaCode, plan.CompanyRequiresMfa));
        var second = await DraftAsync(c);
        Assert.Equal(SalesDraftStepRules.MfaWrong, await FieldErrorAsync(() => SubmitAsync(c, second, Pwd()), "mfaCode"));
        await SubmitAsync(c, second, Pwd(Code(c.Secret!)));
        Assert.NotNull(await SessionAal2Async(c));

        // sin TOTP y con el MFA apagado: la contraseña sola, como siempre (y renueva la verificación de la sesión, como siempre)
        var plain = await WorldAsync("L271 sin MFA ni TOTP", mode: null, mfa: false);
        await plain.W.ExecAsync($"UPDATE dbo.Tenant SET MfaRequired = 0 WHERE TenantId = {plain.W.TenantId}");
        Assert.False((await SubmitAuthAsync(plain)).RequiresMfaCode);
        await SubmitAsync(plain, await DraftAsync(plain), Pwd());
        Assert.NotNull(await SessionAal2Async(plain));
        Assert.DoesNotContain("mfaSkipped", (await SubmitEventsAsync(plain))[0].Detail);
    }

    // ---------------------------------------------------------------- WINDOW

    [SqlServerFact]
    public async Task Window_first_submission_with_password_and_mfa_and_the_next_one_with_the_session_without_anything()
    {
        var c = await WorldAsync("L261 ventana", M.Window);

        var plan = await SubmitAuthAsync(c);
        Assert.Equal((M.Window, false, true, true, false), (plan.Mode, plan.SessionVerified, plan.RequiresPassword, plan.RequiresMfaCode, plan.SessionAllowed));
        var first = await DraftAsync(c);
        var notYet = await Assert.ThrowsAsync<StepUpRequiredException>(() => SubmitAsync(c, first, Session));   // sin verificación todavía: 403 y el cliente pide la contraseña
        Assert.Equal((403, "aal2_required"), (notYet.StatusCode, notYet.Code));
        Assert.Null(await SubmittedWithAsync(c, first));
        Assert.Equal(SalesDraftStepRules.MfaWrong, await FieldErrorAsync(() => SubmitAsync(c, first, Pwd()), "mfaCode"));
        await SubmitAsync(c, first, Pwd(Code(c.Secret!)));
        Assert.Equal(SalesSubmitAuth.Password, await SubmittedWithAsync(c, first));
        var verifiedAt = await SessionAal2Async(c);
        Assert.NotNull(verifiedAt);

        // dentro de la ventana: nada que pedir (el token del cliente no cambió: cuenta la verificación guardada en la sesión)
        plan = await SubmitAuthAsync(c);
        Assert.Equal((true, false, false, true, true), (plan.SessionVerified, plan.RequiresPassword, plan.RequiresMfaCode, plan.SessionAllowed, plan.BiometricAllowed));
        Assert.Equal(verifiedAt!.Value.AddMinutes(30), plan.SessionVerifiedUntilUtc!.Value, TimeSpan.FromSeconds(1));
        var second = await DraftAsync(c);
        var sent = await SubmitAsync(c, second, Session);
        Assert.Equal((SalesOrderStatuses.Requested, SalesSubmitAuth.Session), (sent.Status, sent.Terms!.SubmittedWithAuth));
        Assert.Equal(SalesSubmitAuth.Session, await SubmittedWithAsync(c, second));   // el CHECK de la base acepta SESSION
        Assert.Equal(verifiedAt, await SessionAal2Async(c));   // SESSION no alarga la ventana: cuenta desde la última verificación real

        var events = await SubmitEventsAsync(c);
        Assert.Equal(2, events.Count);
        Assert.Contains("\"method\":\"SESSION\"", events[1].Detail);
        Assert.Contains("\"mode\":\"WINDOW\"", events[1].Detail);
        Assert.Contains($"\"session\":{c.Session}", events[1].Detail);
    }

    [SqlServerFact]
    public async Task Session_outside_the_window_is_403_and_the_window_of_the_company_decides()
    {
        var c = await WorldAsync("L261 fuera de ventana", M.Window);
        await c.W.ExecAsync($"UPDATE dbo.RefreshToken SET Aal2VerifiedAtUtc = DATEADD(MINUTE, -31, SYSUTCDATETIME()) WHERE RefreshTokenId = {c.Session}");
        var order = await DraftAsync(c);

        var plan = await SubmitAuthAsync(c);
        Assert.Equal((false, true, true, (DateTime?)null), (plan.SessionVerified, plan.RequiresPassword, plan.RequiresMfaCode, plan.SessionVerifiedUntilUtc));
        await Assert.ThrowsAsync<StepUpRequiredException>(() => SubmitAsync(c, order, Session));
        await Assert.ThrowsAsync<StepUpRequiredException>(() => SubmitAsync(c, order, Biometric));

        // con la ventana de 60 minutos la misma verificación sigue vigente
        await c.W.ExecAsync($"UPDATE dbo.Tenant SET Aal2WindowMinutes = 60 WHERE TenantId = {c.W.TenantId}");
        plan = await SubmitAuthAsync(c);
        Assert.Equal((60, true, false), (plan.WindowMinutes, plan.SessionVerified, plan.RequiresPassword));
        Assert.Equal(SalesSubmitAuth.Session, (await SubmitAsync(c, order, Session)).Terms!.SubmittedWithAuth);

        // una sesión cerrada no cuenta
        await c.W.ExecAsync($"UPDATE dbo.RefreshToken SET RevokedAtUtc = SYSUTCDATETIME() WHERE RefreshTokenId = {c.Session}");
        Assert.False((await SubmitAuthAsync(c)).SessionVerified);
    }

    // ---------------------------------------------------------------- TRUSTED_NETWORK

    [SqlServerFact]
    public async Task Trusted_network_from_the_network_asks_only_the_password_and_from_another_ip_password_and_mfa()
    {
        var c = await WorldAsync("L261 red de confianza", M.TrustedNetwork);

        var inside = await SubmitAuthAsync(c, OfficeIp);
        Assert.Equal((M.TrustedNetwork, true, false, true, true), (inside.Mode, inside.RequiresPassword, inside.RequiresMfaCode, inside.TrustedNetworkSkipsMfa, inside.TrustedNetworkEnabled));
        var first = await DraftAsync(c);
        Assert.Equal(SalesDraftStepRules.PasswordRequired, await FieldErrorAsync(() => SubmitAsync(c, first, new SalesOrderSubmitRequest(SalesSubmitAuth.Password), OfficeIp), "password"));
        Assert.Equal(SalesDraftStepRules.PasswordWrong, await FieldErrorAsync(() => SubmitAsync(c, first, Pwd(password: "equivocada"), OfficeIp), "password"));
        Assert.Equal(1, await c.W.ScalarAsync<int>($"SELECT AccessFailedCount FROM dbo.AspNetUsers WHERE Id = {c.Seller}"));   // cuenta para el bloqueo
        var sent = await SubmitAsync(c, first, Pwd(), OfficeIp);
        Assert.Equal((SalesOrderStatuses.Requested, SalesSubmitAuth.Password), (sent.Status, sent.Terms!.SubmittedWithAuth));
        Assert.Equal(0, await c.W.ScalarAsync<int>($"SELECT AccessFailedCount FROM dbo.AspNetUsers WHERE Id = {c.Seller}"));
        Assert.Null(await SessionAal2Async(c));   // sin código MFA no hay verificación AAL2: la huella y las acciones sensibles siguen pidiéndola

        var second = await DraftAsync(c);
        await Assert.ThrowsAsync<StepUpRequiredException>(() => SubmitAsync(c, second, Biometric, OfficeIp));
        Assert.Equal(SalesSubmitReauthRules.SessionNotAllowed, await FieldErrorAsync(() => SubmitAsync(c, second, Session, OfficeIp), "authMethod"));

        // desde otra IP: contraseña y MFA
        var outside = await SubmitAuthAsync(c, OtherIp);
        Assert.Equal((true, true, false), (outside.RequiresPassword, outside.RequiresMfaCode, outside.TrustedNetworkSkipsMfa));
        Assert.Equal(SalesDraftStepRules.MfaWrong, await FieldErrorAsync(() => SubmitAsync(c, second, Pwd(), OtherIp), "mfaCode"));
        await SubmitAsync(c, second, Pwd(Code(c.Secret!)), OtherIp);
        Assert.NotNull(await SessionAal2Async(c));

        var events = await SubmitEventsAsync(c);
        Assert.Equal(2, events.Count);
        Assert.Contains("\"mfaSkipped\":\"trusted_network\"", events[0].Detail);
        Assert.Contains("\"network\":\"Oficina\"", events[0].Detail);
        Assert.Contains("\"cidr\":\"203.0.113.0/24\"", events[0].Detail);
        Assert.Contains("\"mode\":\"TRUSTED_NETWORK\"", events[0].Detail);
        Assert.DoesNotContain(OfficeIp, events[0].Detail);   // la IP completa no va en el detalle (va en la columna de la IP del evento)
        Assert.Equal(OfficeIp, events[0].Ip);
        Assert.DoesNotContain("mfaSkipped", events[1].Detail);
        Assert.Equal(OtherIp, events[1].Ip);
    }

    [SqlServerFact]
    public async Task People_excluded_from_the_trusted_network_keep_the_mfa_and_without_mfa_only_the_password_as_always()
    {
        // marca individual «siempre MFA»
        var always = await WorldAsync("L261 siempre MFA", M.TrustedNetwork, alwaysMfa: true);
        var plan = await SubmitAuthAsync(always, OfficeIp);
        Assert.Equal((true, false), (plan.RequiresMfaCode, plan.TrustedNetworkSkipsMfa));
        var order = await DraftAsync(always);
        Assert.Equal(SalesDraftStepRules.MfaWrong, await FieldErrorAsync(() => SubmitAsync(always, order, Pwd(), OfficeIp), "mfaCode"));
        await SubmitAsync(always, order, Pwd(Code(always.Secret!)), OfficeIp);
        Assert.DoesNotContain("mfaSkipped", (await SubmitEventsAsync(always))[0].Detail);

        // administrador de plataforma
        var root = await WorldAsync("L261 plataforma", M.TrustedNetwork);
        await root.W.ExecAsync($"UPDATE dbo.AspNetUsers SET IsPlatformAdmin = 1 WHERE Id = {root.Seller}");
        plan = await SubmitAuthAsync(root, OfficeIp);
        Assert.Equal((true, false), (plan.RequiresMfaCode, plan.TrustedNetworkSkipsMfa));
        var rootOrder = await DraftAsync(root);
        Assert.Equal(SalesDraftStepRules.MfaWrong, await FieldErrorAsync(() => SubmitAsync(root, rootOrder, Pwd(), OfficeIp), "mfaCode"));

        // sin MFA inscrito: no hay código que saltar; la contraseña sola, como siempre (y renueva la verificación de la sesión, como siempre)
        var plain = await WorldAsync("L261 sin MFA", M.TrustedNetwork, mfa: false);
        plan = await SubmitAuthAsync(plain, OfficeIp);
        Assert.Equal((true, false, false), (plan.RequiresPassword, plan.RequiresMfaCode, plan.TrustedNetworkSkipsMfa));
        var plainOrder = await DraftAsync(plain);
        await SubmitAsync(plain, plainOrder, Pwd(), OfficeIp);
        Assert.NotNull(await SessionAal2Async(plain));
        Assert.DoesNotContain("mfaSkipped", (await SubmitEventsAsync(plain))[0].Detail);
    }

    [SqlServerFact]
    public async Task With_the_feature_off_in_the_server_trusted_network_behaves_as_always_and_the_settings_say_so()
    {
        var c = await WorldAsync("L261 función apagada", M.TrustedNetwork);
        var plan = await SubmitAuthAsync(c, OfficeIp, trustedEnabled: false);
        Assert.Equal((M.TrustedNetwork, false, true, false), (plan.Mode, plan.TrustedNetworkEnabled, plan.RequiresMfaCode, plan.TrustedNetworkSkipsMfa));
        var order = await DraftAsync(c);
        Assert.Equal(SalesDraftStepRules.MfaWrong, await FieldErrorAsync(() => SubmitAsync(c, order, Pwd(), OfficeIp, trustedEnabled: false), "mfaCode"));
        await SubmitAsync(c, order, Pwd(Code(c.Secret!)), OfficeIp, trustedEnabled: false);
        Assert.DoesNotContain("mfaSkipped", (await SubmitEventsAsync(c))[0].Detail);

        // los ajustes de la compañía (el DI real la deja apagada, como producción por omisión): se guarda TRUSTED_NETWORK y se avisa que está apagada
        await using var s = c.W.Scope();
        var settings = await s.Get<TenantService>().GetSettingsAsync(default);
        Assert.Equal((M.TrustedNetwork, false), (settings.SalesSubmitReauthMode, settings.TrustedNetworkEnabled));
    }

    // ---------------------------------------------------------------- ajustes de la compañía

    [SqlServerFact]
    public async Task The_company_settings_save_validate_and_audit_the_mode()
    {
        var c = await WorldAsync("L261 ajustes", mode: null, mfa: false);
        static TenantSettingsUpdateRequest Req(string mode) => new(null, null, null, null, null, null, null, null, null, null, null) { SalesSubmitReauthMode = mode };

        await using (var s = c.W.Scope())
        {
            var svc = s.Get<TenantService>();
            Assert.Equal(M.Always, (await svc.GetSettingsAsync(default)).SalesSubmitReauthMode);
            var bad = await Assert.ThrowsAsync<ValidationException>(() => svc.UpdateSettingsAsync(Req("NEVER"), default));
            Assert.Equal((400, SalesSubmitReauthRules.ModeInvalid), (bad.StatusCode, bad.Message));
            Assert.True(bad.Errors!.ContainsKey("salesSubmitReauthMode"));
        }
        await using (var s = c.W.Scope())
        {
            var saved = await s.Get<TenantService>().UpdateSettingsAsync(Req(" window "), default);
            Assert.Equal(M.Window, saved.SalesSubmitReauthMode);
        }
        Assert.Equal(M.Window, await c.W.ScalarAsync<string>($"SELECT SalesSubmitReauthMode FROM dbo.Tenant WHERE TenantId = {c.W.TenantId}"));
        // otro cambio de los ajustes sin el campo no lo toca
        await using (var s = c.W.Scope())
            Assert.Equal(M.Window, (await s.Get<TenantService>().UpdateSettingsAsync(new TenantSettingsUpdateRequest(null, null, null, null, null, 30, null, null, null, null, null), default)).SalesSubmitReauthMode);
        // la auditoría de la compañía guarda el cambio (como Aal2WindowMinutes)
        Assert.Equal(1, await c.W.ScalarAsync<int>($"""
            SELECT COUNT(*) FROM dbo.AuditLog a JOIN dbo.LookupCode l ON l.LookupCodeId = a.EntityTypeLookupId
            WHERE l.InternalCode = N'{EntityTypes.Tenant}' AND a.EntityId = {c.W.TenantId} AND a.ChangesJson LIKE N'%SalesSubmitReauthMode%'
            """));
    }
}
