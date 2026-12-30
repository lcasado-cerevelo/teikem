using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Routing;
using Microsoft.Data.SqlClient;
using Teikem.Api.Auth;
using Teikem.Api.Controllers;
using Teikem.Domain.Constants;
using Teikem.Domain.Identity;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Xunit;
using K = Teikem.Domain.Sales.SalesDeviceKeyRules;
using O = Teikem.Domain.Sales.SalesOfflineOutcomes;
using P = Teikem.Domain.Sales.SalesOfflineProblemCodes;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-30 — reglas puras de la llave del teléfono: la cadena canónica y dos vectores firmados con WebCrypto (JavaScript), que la app usa en sus propias pruebas; qué llave,
/// qué firma y qué fecha valen; y los permisos de los endpoints.
/// </summary>
public sealed class SalesDeviceKeyRulesTests
{
    private const string VectorKey = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEStrtba5bRypElZ/eLXaoPz96kLJPuSp+PX2qGp3+KKA19usaPCP29MdzaycrQr5APL6J6cFcBGNkO/87jVAnBg==";
    private static readonly Guid Client = Guid.Parse("9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d");
    private static readonly Guid A = Guid.Parse("1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed");
    private static readonly Guid B = Guid.Parse("6ec0bd7f-11c0-43da-975e-2a8ad9ebae0b");

    public static readonly TheoryData<string, string, string> Vectors = new()
    {
        {
            K.Canonical(7, 42, Guid.Parse("3F2B8C1E-5D4A-4E6F-9A7B-0C1D2E3F4A5B"), 1, Client, new[] { (A, 12m, 0m) }, "2026-12-30T15:04:05.123Z"),
            "TEIKEM-SALES-ORDER-V1\ntenant:7\nuser:42\norder:3f2b8c1e-5d4a-4e6f-9a7b-0c1d2e3f4a5b\nrevision:1\nclient:9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d\n"
            + "line:1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed:12.000:0.000\nsignedAt:2026-12-30T15:04:05.123Z",
            "Tp5nVRx7Vh51FOQnA8PuGcwCLp3BWwwxvmX7NZUKGlDdo8cyzathkh1e/Qp6hGJJiDGkCglO0fXWno3z6lC7aw=="
        },
        {
            K.Canonical(7, 42, Guid.Parse("c0a80101-7f3e-4c2b-8d1a-6e5f4d3c2b1a"), 3, Client, new[] { (A, 7.5m, 2m), (B, 100.000m, 0m) }, "2026-12-31T00:00:00.000Z"),
            "TEIKEM-SALES-ORDER-V1\ntenant:7\nuser:42\norder:c0a80101-7f3e-4c2b-8d1a-6e5f4d3c2b1a\nrevision:3\nclient:9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d\n"
            + "line:1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed:7.500:2.000\nline:6ec0bd7f-11c0-43da-975e-2a8ad9ebae0b:100.000:0.000\nsignedAt:2026-12-31T00:00:00.000Z",
            "EA6lLFaGMPMahUHktiDY5d2u3+UeOaLnCY/44EW26PdB1DcK5rXoDovOxN7X/QCKEKf8rXamm6a3k9weN63ELQ=="
        },
    };

    /// <summary>
    /// El texto esperado es el de <c>Number(x).toFixed(3)</c> en JavaScript. Con hasta tres decimales (lo único que cabe en DECIMAL(14,3) y lo único que acepta la orden) es el
    /// mismo que arma el servidor: no hay redondeo que pueda diferir, ni en los valores que en binario no son exactos (1.005, 2.675).
    /// </summary>
    [Theory]
    [InlineData("0.125", "0.125")]
    [InlineData("2.675", "2.675")]
    [InlineData("1.005", "1.005")]
    [InlineData("0.001", "0.001")]
    [InlineData("8.5", "8.500")]
    [InlineData("9999999999.998", "9999999999.998")]
    public void Quantities_are_written_like_toFixed_3(string stored, string javascript)
    {
        var q = decimal.Parse(stored, System.Globalization.CultureInfo.InvariantCulture);
        Assert.Contains($"\nline:{A:D}:{javascript}:{javascript}\n", K.Canonical(7, 42, Guid.NewGuid(), 1, Client, new[] { (A, q, q) }, "2026-12-30T15:04:05.123Z"));
        Assert.Equal(SalesRules.QuantityDecimals, SalesRules.QuantityError(q + 0.0005m));
    }

    [Theory, MemberData(nameof(Vectors))]
    public void The_canonical_text_is_exact_and_a_javascript_signature_is_valid(string canonical, string expected, string signature)
    {
        Assert.Equal(expected, canonical);
        Assert.True(K.IsPublicKey(VectorKey));
        Assert.True(K.Verify(VectorKey, canonical, signature));
        Assert.False(K.Verify(VectorKey, canonical + "\n", signature));
        Assert.False(K.Verify(VectorKey, canonical.Replace(":0.000\n", ":1.000\n", StringComparison.Ordinal), signature));
    }

    [Fact]
    public void Only_p1363_and_a_p256_spki_are_accepted()
    {
        using var ec = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var spki = Convert.ToBase64String(ec.ExportSubjectPublicKeyInfo());
        var data = Encoding.UTF8.GetBytes("x");
        Assert.True(K.Verify(spki, "x", Convert.ToBase64String(ec.SignData(data, HashAlgorithmName.SHA256))));
        var der = Convert.ToBase64String(ec.SignData(data, HashAlgorithmName.SHA256, DSASignatureFormat.Rfc3279DerSequence));
        foreach (var bad in new[] { null, "", "no es base64", der, Convert.ToBase64String(new byte[64]), " " + Convert.ToBase64String(new byte[64]) }) Assert.False(K.Verify(spki, "x", bad));
        using var p384 = ECDsa.Create(ECCurve.NamedCurves.nistP384);
        using var rsa = RSA.Create(2048);
        foreach (var bad in new[] { null, "", spki[..^4], spki + " ", Convert.ToBase64String(p384.ExportSubjectPublicKeyInfo()), Convert.ToBase64String(rsa.ExportSubjectPublicKeyInfo()),
                     Convert.ToBase64String(Convert.FromBase64String(spki)[..27].Concat(new byte[64]).ToArray()) })   // el último: un punto que no está en la curva
            Assert.False(K.IsPublicKey(bad));
    }

    [Theory]
    [InlineData("2026-12-30T15:04:05.123Z", true)]
    [InlineData("2026-12-30T15:04:05Z", false)]
    [InlineData("2026-12-30T15:04:05.1234567Z", false)]
    [InlineData("2026-12-30T11:04:05.123-04:00", false)]
    [InlineData("2026-13-30T15:04:05.123Z", false)]
    [InlineData("2026-12-30T15:04:05.123Z\n", false)]
    [InlineData(null, false)]
    public void The_signing_time_is_the_text_of_toISOString(string? value, bool ok) => Assert.Equal(ok, K.IsSignedAt(value));

    [Fact]
    public void The_endpoints_have_their_permissions()
    {
        static string[] Perms(MemberInfo m) => m.GetCustomAttributes<RequirePermissionAttribute>().Select(a => a.Policy!).ToArray();
        Assert.Equal(new[] { RequirePermissionAttribute.Prefix + PermissionCatalog.SalesCreate }, Perms(typeof(SalesDeviceKeysController)));
        foreach (var (action, verb) in new[] { ("Register", "POST"), ("Mine", "GET"), ("Revoke", "DELETE") })
        {
            var m = typeof(SalesDeviceKeysController).GetMethod(action)!;
            Assert.Equal(new[] { RequirePermissionAttribute.Prefix + PermissionCatalog.SalesOffline }, Perms(m));
            Assert.Equal(new[] { verb }, Assert.Single(m.GetCustomAttributes<HttpMethodAttribute>()).HttpMethods);
        }
        foreach (var action in new[] { "List", "Revoke" })
            Assert.Equal(new[] { RequirePermissionAttribute.Prefix + PermissionCatalog.AdminUsers }, Perms(typeof(UserSalesDeviceKeysController).GetMethod(action)!));
        foreach (var t in new[] { typeof(SalesDeviceKeysController), typeof(UserSalesDeviceKeysController) })
            Assert.Equal(new[] { ModuleKeys.SalesOrders }, t.GetCustomAttributes<RequireModuleAttribute>().Select(a => a.ModuleKey));
        // la subida automática no exige verificación reciente (AAL2) en ninguna parte
        Assert.Empty(typeof(SalesOfflineSyncController).GetCustomAttributes<RequireAal2Attribute>());
        Assert.Empty(typeof(SalesOfflineSyncController).GetMethods().SelectMany(m => m.GetCustomAttributes<RequireAal2Attribute>()));
    }
}

/// <summary>
/// 2026-12-30 (pedido de Luis: los pedidos sin señal suben solos) — la llave del teléfono contra SQL Server REAL (los tres scripts de producción y el DI real;
/// <see cref="RealOrdersFixture"/>; se omite sin TEIKEM_TEST_SQLSERVER): registrar con la contraseña, revocar (a mano, al registrar otra vez, al cambiar la contraseña, al
/// desactivar la cuenta o la membresía), y subir pedidos firmados: el válido se solicita sin otra confirmación, el alterado o de una llave que no vale se queda en borrador con su
/// motivo sin detener a los demás, y repetir el envío no duplica. Nunca hay correo.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class SalesDeviceKeySqlTests(RealOrdersFixture fx)
{
    private const string Marker = "2026-12-30 — Llave del teléfono del vendedor";
    private const string Password = "Clave-Del-Vendedor-2026";
    private const string At = "2026-12-30T15:04:05.123Z";

    private sealed record Ctx(RealWorld W, int Seller, long Session);

    private async Task<Ctx> WorldAsync(string name, RealWorld? existing = null, string user = "vendedor")
    {
        var w = existing ?? await fx.NewWorldAsync(name);
        var seller = await w.AddUserAsync(user);
        var hash = new PasswordHasher<ApplicationUser>().HashPassword(new ApplicationUser(), Password);
        var codes = string.Join(", ", new[] { PermissionCatalog.SalesView, PermissionCatalog.SalesCreate, PermissionCatalog.SalesOffline }.Select(p => $"N'{p}'"));
        await w.ExecAsync($"""
            UPDATE dbo.AspNetUsers SET PasswordHash = N'{hash}', LockoutEnabled = 1 WHERE Id = {seller};
            INSERT dbo.UserTenant (UserId, TenantId, IsDefault, StatusCodeId, MfaRequired)
            SELECT {seller}, {w.TenantId}, 1, s.StatusCodeId, 0 FROM dbo.StatusCode s WHERE s.Entity = N'{StatusDomains.MembershipStatus}' AND s.InternalCode = N'{MembershipStatuses.Active}';
            INSERT dbo.UserPermission (UserId, TenantId, PermissionId) SELECT {seller}, {w.TenantId}, PermissionId FROM dbo.Permission WHERE Code IN ({codes});
            """);
        var session = await w.ScalarAsync<long>($"""
            INSERT dbo.RefreshToken (UserId, TenantId, TokenHash, ExpiresAtUtc) OUTPUT INSERTED.RefreshTokenId
            VALUES ({seller}, {w.TenantId}, N'{Guid.NewGuid():N}', DATEADD(DAY, 30, SYSUTCDATETIME()))
            """);
        return new Ctx(w, seller, session);
    }

    private static async Task<T> AsAsync<T>(Ctx c, Func<RealScope, Task<T>> act)
    {
        await using var s = c.W.Scope(c.Seller, platformAdmin: false);
        return await act(s);
    }

    private static string Spki(ECDsa key) => Convert.ToBase64String(key.ExportSubjectPublicKeyInfo());

    private static Task<SalesDeviceKeyDto> RegisterAsync(Ctx c, ECDsa key, string device = "tel-1", string name = "Galaxy de Ana", string? password = Password, string? publicKey = null,
        string? protection = "biometric", string? mfa = null)
        => AsAsync(c, s => s.Get<SalesDeviceKeyService>().RegisterAsync(new SalesDeviceKeyRequest(password, mfa, device, name, publicKey ?? Spki(key), protection), c.Session, default));

    private static SalesOfflineOrderRequest Order(Ctx c, Guid key, int revision, params (int Product, decimal Qty)[] lines)
        => new(key, revision, DateTime.UtcNow.AddMinutes(-20), DateTime.UtcNow.AddHours(-2), ClientPublicId: c.W.ClientPublicId, WarehousePublicId: c.W.WarehousePublicId,
            DeliveryMode: SalesDeliveryModes.Delivery, ConsigneePublicId: c.W.ConsigneePublicId,
            Lines: lines.Select(l => new SalesOfflineLineRequest(c.W.Products[l.Product].PublicId, l.Qty, null, 10m * (l.Product + 1))).ToList());

    /// <summary>El pedido firmado como lo firma la app.</summary>
    private static SalesOfflineOrderRequest Signed(Ctx c, ECDsa key, SalesOfflineOrderRequest o, string device = "tel-1", int? user = null)
    {
        var text = K.Canonical(c.W.TenantId, user ?? c.Seller, o.ClientOrderKey!.Value, o.Revision!.Value, o.ClientPublicId!.Value,
            o.Lines!.Select(l => (l.ProductPublicId!.Value, l.Quantity!.Value, l.PendingQuantity ?? 0m)), At);
        return o with { DeviceSignature = new SalesOfflineDeviceSignature(device, At, Convert.ToBase64String(key.SignData(Encoding.UTF8.GetBytes(text), HashAlgorithmName.SHA256))) };
    }

    /// <summary>SUBMIT sin confirmación y sin sesión verificada: como lo manda la app cuando nadie está delante.</summary>
    private static async Task<IReadOnlyList<SalesOfflineOrderResultDto>> PushAsync(Ctx c, SalesOfflineAuthRequest? auth, params SalesOfflineOrderRequest[] orders)
        => (await AsAsync(c, s => s.Get<SalesOfflinePushService>().PushAsync(new SalesOfflinePushRequest(SalesOfflineModes.Submit, auth, orders), c.Session, default))).Results;

    private static async Task RefusedAsync(Ctx c, SalesOfflineOrderRequest order, string code, string message)
    {
        var r = Assert.Single(await PushAsync(c, null, order));
        var p = Assert.Single(r.Problems);
        Assert.Equal((O.NeedsAttention, code, message, SalesOrderStatuses.Draft), (r.Outcome, p.Code, p.Message, r.Order!.Status));
        Assert.Contains("CONFIRM", p.Actions!);
    }

    private static Task<string?> ReasonAsync(Ctx c, Guid key) => c.W.ScalarAsync<string?>($"SELECT RevokedReason FROM dbo.SalesDeviceKey WHERE PublicId = '{key}'");

    // ---------------------------------------------------------------- registro

    [SqlServerFact]
    public async Task Registering_checks_the_phone_and_the_password_and_registering_again_revokes_the_previous_key()
    {
        var c = await WorldAsync("Llave: registro");
        using var ec = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        async Task Bad(string field, string message, Func<Task> act)
        {
            var ex = await Assert.ThrowsAsync<ValidationException>(act);
            Assert.Equal((400, message), (ex.StatusCode, ex.Errors![field][0]));
        }
        await Bad("deviceId", K.DeviceIdInvalid, () => RegisterAsync(c, ec, device: " "));
        await Bad("deviceName", K.DeviceNameInvalid, () => RegisterAsync(c, ec, name: new string('n', 101)));
        await Bad("publicKey", K.PublicKeyInvalid, () => RegisterAsync(c, ec, publicKey: "AAAA"));
        await Bad("protection", K.ProtectionInvalid, () => RegisterAsync(c, ec, protection: "NONE"));
        await Bad("password", K.PasswordRequired, () => RegisterAsync(c, ec, password: null));
        Assert.Equal(0, await c.W.ScalarAsync<int>($"SELECT AccessFailedCount FROM dbo.AspNetUsers WHERE Id = {c.Seller}"));
        await Bad("password", "Contraseña incorrecta.", () => RegisterAsync(c, ec, password: "mala"));
        Assert.Equal(1, await c.W.ScalarAsync<int>($"SELECT AccessFailedCount FROM dbo.AspNetUsers WHERE Id = {c.Seller}"));
        Assert.Equal(0, await c.W.CountAsync("SalesDeviceKey"));

        var first = await RegisterAsync(c, ec);
        Assert.Equal(("tel-1", "Galaxy de Ana", SalesDeviceKeyProtections.Biometric), (first.DeviceId, first.DeviceName, first.Protection));
        var tablet = await RegisterAsync(c, ec, device: "tableta", name: "Tableta", protection: "PIN");
        var second = await RegisterAsync(c, ec, name: "Galaxy nuevo");
        Assert.Equal(SalesDeviceKeyRevokedReasons.Replaced, await ReasonAsync(c, first.PublicId));
        Assert.Equal(new[] { second.PublicId, tablet.PublicId }, (await AsAsync(c, s => s.Get<SalesDeviceKeyService>().MineAsync(default))).Select(k => k.PublicId));
        Assert.Equal(3, await c.W.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.SecurityEvent WHERE UserId = {c.Seller} AND DetailJson LIKE N'%sales_device_key_registered%'"));
        Assert.Equal(4, await c.W.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.AuditLog a JOIN dbo.LookupCode l ON l.LookupCodeId = a.EntityTypeLookupId WHERE a.TenantId = {c.W.TenantId} AND l.InternalCode = N'{K.EntityType}'"));

        // quitar: la mía; la de otro no existe para mí; quien administra usuarios ve y quita las de un usuario de su compañía
        var other = await WorldAsync("", c.W, "otro");
        await Assert.ThrowsAsync<NotFoundException>(() => AsAsync(other, async s => { await s.Get<SalesDeviceKeyService>().RevokeMineAsync(second.PublicId, default); return 0; }));
        await Assert.ThrowsAsync<ForbiddenException>(() => AsAsync(other, s => s.Get<SalesDeviceKeyService>().OfUserAsync(c.Seller, default)));
        await AsAsync(c, async s => { await s.Get<SalesDeviceKeyService>().RevokeMineAsync(second.PublicId, default); return 0; });
        var again = await Assert.ThrowsAsync<NotFoundException>(() => AsAsync(c, async s => { await s.Get<SalesDeviceKeyService>().RevokeMineAsync(second.PublicId, default); return 0; }));
        Assert.Equal("Llave del teléfono no encontrada.", again.Message);
        var admin = await WorldAsync("", c.W, "administrador");
        await c.W.ExecAsync($"INSERT dbo.UserPermission (UserId, TenantId, PermissionId) SELECT {admin.Seller}, {c.W.TenantId}, PermissionId FROM dbo.Permission WHERE Code = 'admin.users'");
        Assert.Equal(tablet.PublicId, Assert.Single(await AsAsync(admin, s => s.Get<SalesDeviceKeyService>().OfUserAsync(c.Seller, default))).PublicId);
        await Assert.ThrowsAsync<NotFoundException>(() => AsAsync(admin, s => s.Get<SalesDeviceKeyService>().OfUserAsync(999999, default)));
        await AsAsync(admin, async s => { await s.Get<SalesDeviceKeyService>().RevokeOfUserAsync(c.Seller, tablet.PublicId, default); return 0; });
        Assert.Equal((SalesDeviceKeyRevokedReasons.User, SalesDeviceKeyRevokedReasons.Admin), (await ReasonAsync(c, second.PublicId), await ReasonAsync(c, tablet.PublicId)));
    }

    [SqlServerFact]
    public async Task Registering_asks_for_the_mfa_code_when_the_company_requires_it()
    {
        var c = await WorldAsync("Llave: MFA");
        using var ec = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var secret = await AsAsync(c, async s =>
        {
            var auth = s.Get<AuthService>();
            var bytes = TotpService.Base32Decode((await auth.EnrollTotpAsync(c.Seller, default)).Secret);
            await auth.ConfirmTotpAsync(c.Seller, new MfaConfirmRequest(TotpService.ComputeCode(bytes, DateTimeOffset.UtcNow.ToUnixTimeSeconds())), default);
            return bytes;
        });
        await c.W.ExecAsync($"UPDATE dbo.Tenant SET MfaRequired = 1 WHERE TenantId = {c.W.TenantId}");
        var ex = await Assert.ThrowsAsync<ValidationException>(() => RegisterAsync(c, ec));
        Assert.Equal("Código MFA inválido.", ex.Errors!["mfaCode"][0]);
        // 2026-12-30: con la pantalla en inglés, el mismo error sale en inglés (la tubería del API: ProblemLocalization.Errors + el diccionario incrustado)
        var localizer = new Teikem.Infrastructure.Localization.MessageLocalizer();
        Assert.Equal("Invalid MFA code.", Assert.Single(Teikem.Api.Middleware.ProblemLocalization.Errors(localizer, ex, "en")!["mfaCode"]));
        Assert.Equal("Código MFA inválido.", Assert.Single(Teikem.Api.Middleware.ProblemLocalization.Errors(localizer, ex, "es")!["mfaCode"]));
        var wrong = await Assert.ThrowsAsync<ValidationException>(() => RegisterAsync(c, ec, password: "mala"));
        Assert.Equal("Incorrect password.", Assert.Single(Teikem.Api.Middleware.ProblemLocalization.Errors(localizer, wrong, "en")!["password"]));
        var empty = await Assert.ThrowsAsync<ValidationException>(() => RegisterAsync(c, ec, password: null));
        Assert.Equal("Enter your password to register the phone.", Assert.Single(Teikem.Api.Middleware.ProblemLocalization.Errors(localizer, empty, "en")!["password"]));
        await RegisterAsync(c, ec, mfa: TotpService.ComputeCode(secret, DateTimeOffset.UtcNow.ToUnixTimeSeconds()));
        await c.W.ExecAsync($"UPDATE dbo.Tenant SET MfaRequired = 0 WHERE TenantId = {c.W.TenantId}");
        await RegisterAsync(c, ec);   // ni la compañía ni la membresía lo exigen: solo la contraseña
    }

    [SqlServerFact]
    public async Task Changing_the_password_disabling_the_user_or_the_membership_revokes_the_keys()
    {
        var c = await WorldAsync("Llave: revocación");
        using var ec = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var key = await RegisterAsync(c, ec);
        await AsAsync(c, async s => { await s.Get<AuthService>().ChangePasswordAsync(new ChangePasswordRequest(Password, "Otra-Clave-Del-Vendedor-2027"), c.Session, default); return 0; });
        Assert.Equal(SalesDeviceKeyRevokedReasons.PasswordChanged, await ReasonAsync(c, key.PublicId));
        await RefusedAsync(c, Signed(c, ec, Order(c, Guid.NewGuid(), 1, (0, 1m))), P.DeviceKeyRevoked, K.KeyRevoked);

        async Task<Guid> Again()
        {
            var id = Guid.NewGuid();
            await c.W.ExecAsync($"INSERT dbo.SalesDeviceKey (PublicId, TenantId, UserId, DeviceId, DeviceName, PublicKey, Protection) VALUES ('{id}', {c.W.TenantId}, {c.Seller}, N'tel-1', N'Tel', '{Spki(ec)}', 'PIN')");
            return id;
        }
        var temp = await Again();
        await c.W.ScopedAsync(s => s.Get<AuthService>().AdminSetTemporaryPasswordAsync(c.Seller, null, default));
        Assert.Equal(SalesDeviceKeyRevokedReasons.PasswordChanged, await ReasonAsync(c, temp));
        var member = await Again();
        await c.W.ScopedAsync(s => s.Get<UserAdminService>().SetMembershipStatusAsync(c.Seller, new MembershipStatusRequest(MembershipStatuses.Suspended), default));
        Assert.Equal(SalesDeviceKeyRevokedReasons.Membership, await ReasonAsync(c, member));
        var disabled = await Again();
        await c.W.ScopedAsync(s => s.Get<UserAdminService>().UpdateUserAsync(c.Seller, new UserUpdateRequest(null, false), default));
        Assert.Equal(SalesDeviceKeyRevokedReasons.UserDisabled, await ReasonAsync(c, disabled));
    }

    // ---------------------------------------------------------------- subir pedidos firmados

    [SqlServerFact]
    public async Task A_signed_order_is_requested_with_nobody_there_and_sending_it_again_does_not_duplicate()
    {
        var c = await WorldAsync("Llave: firmado");
        using var ec = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var key = await RegisterAsync(c, ec);
        await c.W.ExecAsync($"UPDATE dbo.RefreshToken SET Aal2VerifiedAtUtc = NULL WHERE RefreshTokenId = {c.Session}");   // la sesión no tiene ninguna verificación reciente
        var id = Guid.NewGuid();
        var order = Signed(c, ec, Order(c, id, 1, (1, 2.5m), (0, 3m)));
        var r = Assert.Single(await PushAsync(c, null, order));
        Assert.Equal((O.Accepted, SalesOrderStatuses.Requested), (r.Outcome, r.Order!.Status));
        Assert.Equal(SalesSubmitAuth.DeviceKey, await c.W.ScalarAsync<string>($"SELECT SubmittedWithAuth FROM dbo.SalesOrder WHERE ClientOrderKey = '{id}'"));
        Assert.Equal("Solicitada con la firma del teléfono Galaxy de Ana.", await c.W.ScalarAsync<string>($"""
            SELECT TOP 1 h.Comment FROM dbo.EntityStatusHistory h JOIN dbo.LookupCode l ON l.LookupCodeId = h.EntityTypeLookupId JOIN dbo.SalesOrder o ON o.SalesOrderId = h.EntityId
            WHERE o.ClientOrderKey = '{id}' AND l.InternalCode = N'{SalesCodes.EntityType}' ORDER BY h.EntityStatusHistoryId DESC
            """));
        Assert.Equal(1, await c.W.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.SecurityEvent WHERE UserId = {c.Seller} AND DetailJson LIKE N'%sales_submit%' AND DetailJson LIKE N'%{key.PublicId}%'"));

        // la respuesta se perdió: la app lo manda otra vez (aunque la llave ya no valga)
        await AsAsync(c, async s => { await s.Get<SalesDeviceKeyService>().RevokeMineAsync(key.PublicId, default); return 0; });
        var again = Assert.Single(await PushAsync(c, null, order));
        Assert.Equal((O.Accepted, r.Order.Number), (again.Outcome, again.Order!.Number));
        Assert.Equal(1, await c.W.CountAsync("SalesOrder"));
        Assert.Equal(1, await c.W.CountAsync("NotificationOutbox", $"EventCode = N'{Teikem.Infrastructure.Notifications.SalesEventCodes.OrderRequested}'"));
    }

    [SqlServerFact]
    public async Task A_signature_over_quantities_with_three_decimals_is_valid()
    {
        var c = await WorldAsync("Llave: decimales");
        using var ec = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        await RegisterAsync(c, ec);
        var p = c.W.Products;
        // lo que firma la app, escrito a mano con el texto de toFixed(3); dos pedidos porque un producto no se repite en la orden
        foreach (var (first, firstText, second, secondText) in new[] { (0.125m, "0.125", 2.675m, "2.675"), (1.005m, "1.005", 8.5m, "8.500") })
        {
            var order = Order(c, Guid.NewGuid(), 1, (0, first), (1, second));
            var text = $"TEIKEM-SALES-ORDER-V1\ntenant:{c.W.TenantId}\nuser:{c.Seller}\norder:{order.ClientOrderKey:D}\nrevision:1\nclient:{c.W.ClientPublicId:D}\n"
                + $"line:{p[0].PublicId:D}:{firstText}:0.000\nline:{p[1].PublicId:D}:{secondText}:0.000\nsignedAt:{At}";
            var signature = Convert.ToBase64String(ec.SignData(Encoding.UTF8.GetBytes(text), HashAlgorithmName.SHA256));
            var r = Assert.Single(await PushAsync(c, null, order with { DeviceSignature = new SalesOfflineDeviceSignature("tel-1", At, signature) }));
            Assert.True(r.Outcome == O.Accepted, string.Join(" | ", r.Problems.Select(x => $"{x.Code}: {x.Message}")));
            Assert.Equal(SalesOrderStatuses.Requested, r.Order!.Status);
        }
    }

    [SqlServerFact]
    public async Task A_signature_that_does_not_match_leaves_the_order_in_draft_until_it_is_confirmed()
    {
        var c = await WorldAsync("Llave: no vale");
        using var ec = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        using var stranger = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        await RefusedAsync(c, Signed(c, ec, Order(c, Guid.NewGuid(), 1, (0, 1m))), P.DeviceKeyNotRegistered, K.KeyNotRegistered);
        await RegisterAsync(c, ec);
        var good = Signed(c, ec, Order(c, Guid.NewGuid(), 1, (0, 1m)));
        // otra cantidad, otro producto, otro pedido, otra revisión, otra llave, a nombre de otra persona, sin fecha o sin firma
        foreach (var bad in new[]
                 {
                     good with { ClientOrderKey = Guid.NewGuid() },
                     Order(c, Guid.NewGuid(), 1, (0, 2m)) with { DeviceSignature = good.DeviceSignature },
                     Signed(c, ec, Order(c, good.ClientOrderKey!.Value, 1, (0, 1m))) with { Lines = Order(c, Guid.NewGuid(), 1, (1, 1m)).Lines },
                     good with { ClientOrderKey = Guid.NewGuid(), Revision = 2 },
                     Signed(c, stranger, Order(c, Guid.NewGuid(), 1, (0, 1m))),
                     Signed(c, ec, Order(c, Guid.NewGuid(), 1, (0, 1m)), user: c.Seller + 1),
                     Order(c, Guid.NewGuid(), 1, (0, 1m)) with { DeviceSignature = good.DeviceSignature! with { SignedAtUtc = "2026-12-30" } },
                     Order(c, Guid.NewGuid(), 1, (0, 1m)) with { DeviceSignature = new SalesOfflineDeviceSignature("tel-1") },
                 })
            await RefusedAsync(c, bad, P.DeviceSignatureInvalid, K.SignatureInvalid);
        // el teléfono es de otra persona: para esta no está registrado
        var other = await WorldAsync("", c.W, "otro");
        await RefusedAsync(other, Signed(other, ec, Order(other, Guid.NewGuid(), 1, (0, 1m))), P.DeviceKeyNotRegistered, K.KeyNotRegistered);
        Assert.Equal(0m, await c.W.ScalarAsync<decimal>($"SELECT ISNULL(SUM(QtyReserved), 0) FROM dbo.StockBalance WHERE TenantId = {c.W.TenantId}"));

        // el borrador guardado es lo que cuenta: repetir la revisión con el contenido firmado no cambia lo que ya estaba guardado con otro
        var id = Guid.NewGuid();
        await AsAsync(c, s => s.Get<SalesOfflinePushService>().PushAsync(new SalesOfflinePushRequest(SalesOfflineModes.Check, null, new[] { Order(c, id, 1, (0, 9m)) }), c.Session, default));
        var swapped = Signed(c, ec, Order(c, id, 1, (0, 1m)));
        await RefusedAsync(c, swapped, P.DeviceSignatureInvalid, K.SignatureInvalid);
        // la app pide la contraseña y lo manda sin la firma, como siempre
        var ok = Assert.Single(await PushAsync(c, new SalesOfflineAuthRequest(SalesSubmitAuth.Password, Password), swapped with { DeviceSignature = null }));
        Assert.Equal(O.Accepted, ok.Outcome);
    }

    [SqlServerFact]
    public async Task A_mixed_upload_requests_each_order_with_its_own_confirmation()
    {
        var c = await WorldAsync("Llave: mixto");
        using var ec = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        await RegisterAsync(c, ec);
        SalesOfflineOrderRequest[] Batch() => new[]
        {
            Signed(c, ec, Order(c, Guid.NewGuid(), 1, (0, 1m))), Order(c, Guid.NewGuid(), 1, (0, 1m)),
            Order(c, Guid.NewGuid(), 1, (0, 1m)) with { DeviceSignature = new SalesOfflineDeviceSignature("tel-1", At, "x") },
        };
        var alone = await PushAsync(c, null, Batch());
        Assert.Equal(new[] { O.Accepted, O.NeedsAttention, O.NeedsAttention }, alone.Select(r => r.Outcome));
        Assert.Equal((P.ConfirmationRequired, K.ConfirmationRequired), (alone[1].Problems[0].Code, alone[1].Problems[0].Message));
        Assert.Equal(P.DeviceSignatureInvalid, alone[2].Problems[0].Code);
        // con la contraseña, el que viene sin firma también; el de la firma mala, no (la firma manda)
        var confirmed = await PushAsync(c, new SalesOfflineAuthRequest(SalesSubmitAuth.Password, Password), Batch());
        Assert.Equal(new[] { O.Accepted, O.Accepted, O.NeedsAttention }, confirmed.Select(r => r.Outcome));
        // sin ninguno firmado, como hoy: 400
        var none = await Assert.ThrowsAsync<ValidationException>(() => PushAsync(c, null, Order(c, Guid.NewGuid(), 1, (0, 1m))));
        Assert.True(none.Errors!.ContainsKey("authMethod"));
        // lo demás se sigue revisando: falta inventario
        var shortage = Assert.Single(await PushAsync(c, null, Signed(c, ec, Order(c, Guid.NewGuid(), 1, (0, 500m)))));
        Assert.Equal((O.NeedsAttention, P.InsufficientStock), (shortage.Outcome, shortage.Problems[0].Code));
    }

    // ---------------------------------------------------------------- la sección

    [SqlServerFact]
    public async Task The_section_runs_twice_without_changes()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección de la llave del teléfono en logistica-db-update.sql.");
        var batches = Regex.Split(SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal)), @"^\s*GO\s*$", RegexOptions.Multiline).Select(b => b.Trim())
            .Where(b => Regex.Replace(b, @"/\*.*?\*/", string.Empty, RegexOptions.Singleline).Trim().Length > 0).ToList();
        var c = await WorldAsync("Llave: sección");
        const string shape = """
            SELECT CONCAT((SELECT COUNT(*) FROM dbo.LookupCode), '|', (SELECT COUNT(*) FROM sys.columns WHERE object_id = OBJECT_ID('dbo.SalesDeviceKey')), '|',
                (SELECT COUNT(*) FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.SalesDeviceKey')), '|',
                (SELECT COUNT(*) FROM sys.check_constraints WHERE parent_object_id IN (OBJECT_ID('dbo.SalesDeviceKey'), OBJECT_ID('dbo.SalesOrder'))))
            """;
        var before = await c.W.ScalarAsync<string>(shape);
        await using (var con = new SqlConnection(c.W.ConnectionString))
        {
            await con.OpenAsync();
            foreach (var batch in batches.Concat(batches))
            {
                await using var cmd = con.CreateCommand();
                cmd.CommandText = batch;
                await cmd.ExecuteNonQueryAsync();
            }
        }
        Assert.Equal(before, await c.W.ScalarAsync<string>(shape));
        Assert.Contains("DEVICE_KEY", await c.W.ScalarAsync<string>("SELECT definition FROM sys.check_constraints WHERE name = 'CK_SalesOrder_SubmittedWithAuth'"));
        // una sola activa por persona y teléfono; revocada, con motivo
        string Insert(string revoked) => $"INSERT dbo.SalesDeviceKey (TenantId, UserId, DeviceId, DeviceName, PublicKey, Protection, RevokedAtUtc, RevokedReason) VALUES ({c.W.TenantId}, {c.Seller}, N'x', N'x', 'x', 'PIN', {revoked})";
        await c.W.ExecAsync(Insert("NULL, NULL"));
        await c.W.ExecAsync(Insert("SYSUTCDATETIME(), 'USER'"));
        await Assert.ThrowsAsync<SqlException>(() => c.W.ExecAsync(Insert("NULL, NULL")));
        await Assert.ThrowsAsync<SqlException>(() => c.W.ExecAsync(Insert("SYSUTCDATETIME(), NULL")));
    }
}
