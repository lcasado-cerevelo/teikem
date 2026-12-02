using System.Net;
using System.Reflection;
using System.Security.Claims;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.ApplicationParts;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Teikem.Api.Controllers;
using Teikem.Api.Middleware;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Domain.Identity;
using Teikem.Infrastructure;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Mensajes bilingües F2 (P1) — el idioma preferido guardado en el servidor, en la base REAL armada con los tres scripts de producción (se omite sin
/// TEIKEM_TEST_SQLSERVER): los CHECK de AspNetUsers.PreferredLang y Driver.PreferredLang, la sección F2 de logistica-db-update.sql corrida dos veces
/// (también sobre una base a la que le falta), el login y la renovación que devuelven el idioma guardado sin pisarlo, y PUT /api/v1/me/language de
/// punta a punta por HTTP (Kestrel en un puerto local con el MeController real): es, en, valor inválido (400 bilingüe), sesión del portal y sin sesión
/// (401). Nunca hay correo: ningún camino probado envía, y el servidor de prueba no levanta trabajos de fondo.
/// Nota (2026-12-02, decisión de Luis «nadie se queda sin idioma»): las columnas pasaron a NOT NULL DEFAULT 'es' (sección siguiente del update.sql,
/// probada en <see cref="LanguageForEveryoneSqlTests"/>) y el inicio de sesión ya no llena la columna con el idioma de la pantalla. Las pruebas de F2
/// que fijaban «NULL permitido» y «el primer login guarda el idioma de la pantalla» se cambiaron a lo nuevo.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class PreferredLanguageSqlTests(RealOrdersFixture fx)
{
    private const string Marker = "2026-12-02 — Mensajes bilingües F2 (P1): idioma preferido guardado en el servidor";
    private const string Password = "Clave-Idioma-2026x";

    private static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección del idioma preferido en logistica-db-update.sql.");
        return SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal));
    }

    private static async Task RunSectionAsync(string connectionString)
    {
        var batches = Regex.Split(Section(), @"^\s*GO\s*$", RegexOptions.Multiline).Select(b => b.Trim())
            .Where(b => Regex.Replace(b, @"/\*.*?\*/", string.Empty, RegexOptions.Singleline).Trim().Length > 0).ToList();
        Assert.Equal(4, batches.Count);
        await using var c = new SqlConnection(connectionString);
        await c.OpenAsync();
        foreach (var batch in batches)
        {
            await using var cmd = c.CreateCommand();
            cmd.CommandText = batch;
            await cmd.ExecuteNonQueryAsync();
        }
    }

    private static async Task<int> ErrorAsync(RealWorld w, string sql)
    {
        try { await w.ExecAsync(sql); return 0; }
        catch (SqlException e) { return e.Number; }
    }

    /// <summary>Una persona que puede entrar con contraseña a la compañía del mundo (membresía activa, sin primer ingreso pendiente, compañía sin MFA
    /// obligatorio). <paramref name="preferredLang"/> null = se queda con el idioma por omisión de la columna ('es').</summary>
    private static async Task<(int UserId, string Email)> LoginUserAsync(RealWorld w, string name, string? preferredLang)
    {
        var userId = await w.AddUserAsync(name);
        var hash = new PasswordHasher<ApplicationUser>().HashPassword(new ApplicationUser(), Password);
        await w.ExecAsync($"""
            UPDATE dbo.AspNetUsers SET PasswordHash = N'{hash}', SecurityStamp = N'{Guid.NewGuid():N}'{(preferredLang is null ? "" : $", PreferredLang = N'{preferredLang}'")} WHERE Id = {userId};
            UPDATE dbo.Tenant SET MfaRequired = 0 WHERE TenantId = {w.TenantId};
            INSERT dbo.UserTenant (UserId, TenantId, IsDefault, StatusCodeId, MfaRequired)
            SELECT {userId}, {w.TenantId}, 1, s.StatusCodeId, 0 FROM dbo.StatusCode s WHERE s.Entity = N'{StatusDomains.MembershipStatus}' AND s.InternalCode = N'{MembershipStatuses.Active}';
            """);
        return (userId, $"{name}{w.TenantId}@pruebas.invalid");
    }

    internal static async Task<AuthResultDto> LoginAsync(RealWorld w, string email, string? lang)
    {
        await using var s = w.Scope();
        s.Tenant.UserId = null; s.Tenant.IsAuthenticated = false; s.Tenant.IsPlatformAdmin = false;   // el login es anónimo
        s.Tenant.Lang = lang ?? "es";
        s.Tenant.LangFromRequest = lang is not null;
        return await s.Get<AuthService>().LoginAsync(new LoginRequest(email, Password, null, null), default);
    }

    internal static Task<(int UserId, string Email)> NewLoginUserAsync(RealWorld w, string name, string? preferredLang) => LoginUserAsync(w, name, preferredLang);

    private static Task<string?> StoredAsync(RealWorld w, int userId) => w.ScalarAsync<string?>($"SELECT PreferredLang FROM dbo.AspNetUsers WHERE Id = {userId}");

    // ---------------------------------------------------------------- base de datos

    [SqlServerFact]
    public async Task The_columns_are_not_null_nvarchar_2_with_default_es_and_the_checks_accept_only_lowercase_es_and_en()
    {
        var w = await fx.NewWorldAsync("Idioma CHECK", products: 1);
        foreach (var table in new[] { "AspNetUsers", "Driver" })
        {
            Assert.Equal("nvarchar", await w.ScalarAsync<string>($"SELECT TYPE_NAME(system_type_id) FROM sys.columns WHERE object_id = OBJECT_ID('dbo.{table}') AND name = 'PreferredLang'"));
            Assert.Equal(4, await w.ScalarAsync<int>($"SELECT max_length FROM sys.columns WHERE object_id = OBJECT_ID('dbo.{table}') AND name = 'PreferredLang'"));   // NVARCHAR(2) = 4 bytes
            Assert.False(await w.ScalarAsync<bool>($"SELECT is_nullable FROM sys.columns WHERE object_id = OBJECT_ID('dbo.{table}') AND name = 'PreferredLang'"));   // 2026-12-02: NOT NULL
        }

        var user = await w.AddUserAsync("chk");
        Assert.Equal("es", await StoredAsync(w, user));   // un usuario creado sin idioma toma el DEFAULT 'es'
        foreach (var bad in new[] { "fr", "EN", "Es", "e", " " })
            Assert.Equal(547, await ErrorAsync(w, $"UPDATE dbo.AspNetUsers SET PreferredLang = N'{bad}' WHERE Id = {user}"));
        Assert.Equal(0, await ErrorAsync(w, $"UPDATE dbo.AspNetUsers SET PreferredLang = N'en' WHERE Id = {user}"));
        Assert.Equal(0, await ErrorAsync(w, $"UPDATE dbo.AspNetUsers SET PreferredLang = N'es' WHERE Id = {user}"));
        Assert.Equal(515, await ErrorAsync(w, $"UPDATE dbo.AspNetUsers SET PreferredLang = NULL WHERE Id = {user}"));   // ya no se puede dejar sin idioma
        Assert.Contains(await ErrorAsync(w, $"UPDATE dbo.AspNetUsers SET PreferredLang = N'esp' WHERE Id = {user}"), new[] { 8152, 2628 });   // más de 2 caracteres (truncado)

        var activeDriver = await w.ScalarAsync<int>($"SELECT StatusCodeId FROM dbo.StatusCode WHERE Entity = N'{StatusDomains.DriverStatus}' AND InternalCode = N'{DriverStatuses.Active}'");
        var driver = await w.ScalarAsync<int>($"INSERT dbo.Driver (TenantId, EmployeeCode, FullName, StatusCodeId) OUTPUT INSERTED.DriverId VALUES ({w.TenantId}, N'IDI-1', N'Chofer sin usuario', {activeDriver})");
        Assert.Equal("es", await w.ScalarAsync<string?>($"SELECT PreferredLang FROM dbo.Driver WHERE DriverId = {driver}"));
        Assert.Equal(547, await ErrorAsync(w, $"UPDATE dbo.Driver SET PreferredLang = N'pt' WHERE DriverId = {driver}"));
        Assert.Equal(547, await ErrorAsync(w, $"UPDATE dbo.Driver SET PreferredLang = N'EN' WHERE DriverId = {driver}"));
        Assert.Equal(515, await ErrorAsync(w, $"UPDATE dbo.Driver SET PreferredLang = NULL WHERE DriverId = {driver}"));
        Assert.Equal(0, await ErrorAsync(w, $"UPDATE dbo.Driver SET PreferredLang = N'en' WHERE DriverId = {driver}"));

        // y EF lee lo guardado (mapeo 1:1)
        await using var s = w.Scope();
        Assert.Equal("en", s.Db.Drivers.Where(d => d.DriverId == driver).Select(d => d.PreferredLang).Single());
    }

    [SqlServerFact]
    public async Task Running_the_section_twice_on_a_base_without_the_columns_creates_them_once_and_running_it_again_changes_nothing()
    {
        var w = await fx.NewWorldAsync("Idioma sección", products: 1);
        var user = await w.AddUserAsync("sec");
        await w.ExecAsync($"UPDATE dbo.AspNetUsers SET PreferredLang = N'en' WHERE Id = {user}");

        // 1) sobre la base que ya la tiene (db-init la corrió, y también la sección siguiente): dos veces más, nada cambia ni se borra
        await RunSectionAsync(w.ConnectionString);
        await RunSectionAsync(w.ConnectionString);
        Assert.Equal("en", await StoredAsync(w, user));
        Assert.Equal(2, await w.ScalarAsync<int>("SELECT COUNT(*) FROM sys.check_constraints WHERE name IN ('CK_AspNetUsers_PreferredLang', 'CK_Driver_PreferredLang')"));
        Assert.False(await w.ScalarAsync<bool>("SELECT is_nullable FROM sys.columns WHERE object_id = OBJECT_ID('dbo.AspNetUsers') AND name = 'PreferredLang'"));   // F2 no deshace lo de después

        // 2) una base de producción de antes de esta sección (sin las columnas ni los CHECK): la sección los crea y, corrida otra vez, no hace nada.
        // Pase lo que pase, la base compartida de la colección vuelve a quedar como en producción: F2 y luego la sección «nadie se queda sin idioma».
        await w.ExecAsync("""
            ALTER TABLE dbo.AspNetUsers DROP CONSTRAINT CK_AspNetUsers_PreferredLang; ALTER TABLE dbo.AspNetUsers DROP CONSTRAINT DF_AspNetUsers_PreferredLang; ALTER TABLE dbo.AspNetUsers DROP COLUMN PreferredLang;
            ALTER TABLE dbo.Driver DROP CONSTRAINT CK_Driver_PreferredLang; ALTER TABLE dbo.Driver DROP CONSTRAINT DF_Driver_PreferredLang; ALTER TABLE dbo.Driver DROP COLUMN PreferredLang;
            """);
        Assert.Null(await w.ScalarAsync<int?>("SELECT COL_LENGTH('dbo.AspNetUsers', 'PreferredLang')"));
        try
        {
            await RunSectionAsync(w.ConnectionString);
            await RunSectionAsync(w.ConnectionString);
            Assert.Equal(4, await w.ScalarAsync<int>("SELECT COL_LENGTH('dbo.AspNetUsers', 'PreferredLang')"));
            Assert.Equal(4, await w.ScalarAsync<int>("SELECT COL_LENGTH('dbo.Driver', 'PreferredLang')"));
            Assert.Null(await StoredAsync(w, user));   // F2 sola dejaba a los usuarios que ya existían en NULL (los llena la sección siguiente)
            Assert.Equal(0, await w.ScalarAsync<int>("SELECT COUNT(*) FROM dbo.AspNetUsers WHERE PreferredLang IS NOT NULL"));
            Assert.Contains("Latin1_General_BIN", await w.ScalarAsync<string>("SELECT definition FROM sys.check_constraints WHERE name = 'CK_AspNetUsers_PreferredLang'"), StringComparison.OrdinalIgnoreCase);
            Assert.Contains("Latin1_General_BIN", await w.ScalarAsync<string>("SELECT definition FROM sys.check_constraints WHERE name = 'CK_Driver_PreferredLang'"), StringComparison.OrdinalIgnoreCase);
            Assert.Equal(547, await ErrorAsync(w, $"UPDATE dbo.AspNetUsers SET PreferredLang = N'fr' WHERE Id = {user}"));
        }
        finally
        {
            await RunSectionAsync(w.ConnectionString);
            await LanguageForEveryoneSqlTests.RunSectionAsync(w.ConnectionString);
        }
        Assert.Equal("es", await StoredAsync(w, user));   // la sección siguiente lo llena con el idioma de su compañía (es)
        Assert.False(await w.ScalarAsync<bool>("SELECT is_nullable FROM sys.columns WHERE object_id = OBJECT_ID('dbo.Driver') AND name = 'PreferredLang'"));
    }

    // ---------------------------------------------------------------- inicio de sesión y renovación

    [SqlServerFact]
    public async Task Login_returns_the_stored_language_and_never_overwrites_it_with_the_screen_language()
    {
        var w = await fx.NewWorldAsync("Idioma login", products: 1);
        var (english, englishEmail) = await LoginUserAsync(w, "lg", preferredLang: "en");
        var first = await LoginAsync(w, englishEmail, "es");   // una computadora en español: la columna no cambia (solo el selector la cambia)
        Assert.Equal("ok", first.Status);
        Assert.Equal("en", first.Tokens!.PreferredLang);
        Assert.Equal("en", await StoredAsync(w, english));

        var (spanish, spanishEmail) = await LoginUserAsync(w, "pv", preferredLang: "es");
        var r = await LoginAsync(w, spanishEmail, "en");
        Assert.Equal("es", r.Tokens!.PreferredLang);
        Assert.Equal("es", await StoredAsync(w, spanish));
        var anonymous = await LoginAsync(w, spanishEmail, lang: null);   // sin X-Lang ni Accept-Language: lo guardado
        Assert.Equal("es", anonymous.Tokens!.PreferredLang);
    }

    [SqlServerFact]
    public async Task Refreshing_a_session_returns_the_stored_language_and_keeps_it()
    {
        var w = await fx.NewWorldAsync("Idioma renovación", products: 1);
        var (userId, email) = await LoginUserAsync(w, "rf", preferredLang: "en");
        var login = await LoginAsync(w, email, lang: null);

        TokenPairDto refreshed;
        await using (var s = w.Scope(userId, platformAdmin: false))
        {
            (s.Tenant.Lang, s.Tenant.LangFromRequest) = ("es", true);
            refreshed = await s.Get<AuthService>().RefreshAsync(login.Tokens!.RefreshToken, null, default);
        }
        Assert.Equal("en", refreshed.PreferredLang);
        Assert.Equal("en", await StoredAsync(w, userId));
    }

    [SqlServerFact]
    public async Task The_service_saves_the_choice_and_me_returns_it()
    {
        var w = await fx.NewWorldAsync("Idioma servicio", products: 1);
        var (userId, _) = await LoginUserAsync(w, "sv", preferredLang: "es");
        await using var s = w.Scope(userId, platformAdmin: false);
        Assert.Equal("en", (await s.Get<PreferredLanguageService>().SetMineAsync(" EN ", default)).Lang);
        Assert.Equal("en", await StoredAsync(w, userId));
        Assert.Equal("en", (await s.Get<UserAdminService>().GetMeAsync(default)).PreferredLang);
        var bad = await Assert.ThrowsAsync<ValidationException>(() => s.Get<PreferredLanguageService>().SetMineAsync("fr", default));
        Assert.Equal(PreferredLanguageRules.InvalidMessage, bad.Message);
        Assert.Equal("en", await StoredAsync(w, userId));
    }

    // ---------------------------------------------------------------- PUT /api/v1/me/language por HTTP

    [SqlServerFact]
    public async Task Put_me_language_saves_es_and_en_rejects_other_values_in_both_languages_and_needs_a_session()
    {
        var w = await fx.NewWorldAsync("Idioma endpoint", products: 1);
        var (staff, _) = await LoginUserAsync(w, "ep", preferredLang: null);
        var portalUser = await w.AddUserAsync("pp");
        await using var server = await LanguageApiServer.StartAsync(w.ConnectionString);

        var en = await server.PutAsync("{\"lang\":\"en\"}", "es", staff, w.TenantId);
        Assert.Equal(HttpStatusCode.OK, en.Status);
        Assert.Equal("en", en.Body.GetProperty("lang").GetString());
        Assert.Equal("en", await StoredAsync(w, staff));

        var es = await server.PutAsync("{\"lang\":\"es\"}", "en", staff, w.TenantId);   // el selector manda aunque la petición venga en otro idioma
        Assert.Equal(HttpStatusCode.OK, es.Status);
        Assert.Equal("es", await StoredAsync(w, staff));

        var badEs = await server.PutAsync("{\"lang\":\"fr\"}", "es", staff, w.TenantId);
        Assert.Equal(HttpStatusCode.BadRequest, badEs.Status);
        Assert.Equal("validation", badEs.Body.GetProperty("code").GetString());
        Assert.Equal(PreferredLanguageRules.InvalidMessage, badEs.Body.GetProperty("title").GetString());
        Assert.Equal(PreferredLanguageRules.InvalidMessage, badEs.Body.GetProperty("errors").GetProperty("lang")[0].GetString());
        var badEn = await server.PutAsync("{\"lang\":\"en-US\"}", "en-US,en;q=0.9", staff, w.TenantId);
        Assert.Equal(HttpStatusCode.BadRequest, badEn.Status);
        Assert.Equal("The language must be \"es\" (Spanish) or \"en\" (English).", badEn.Body.GetProperty("title").GetString());
        var empty = await server.PutAsync("{}", "es", staff, w.TenantId);
        Assert.Equal(HttpStatusCode.BadRequest, empty.Status);
        Assert.Equal("es", await StoredAsync(w, staff));   // nada inválido se guardó

        // sesión del portal (que no alcanza el resto de /api/v1/me): sí guarda su idioma
        var portal = await server.PutAsync("{\"lang\":\"en\"}", "es", portalUser, w.TenantId, portalClientId: w.ClientId);
        Assert.Equal(HttpStatusCode.OK, portal.Status);
        Assert.Equal("en", await StoredAsync(w, portalUser));
        var portalMe = await server.SendAsync(HttpMethod.Get, "/api/v1/me", null, "es", portalUser, w.TenantId, portalClientId: w.ClientId);
        Assert.Equal(HttpStatusCode.Forbidden, portalMe.Status);

        // sin sesión: 401 y nada cambia
        var anonymous = await server.PutAsync("{\"lang\":\"en\"}", "es", userId: null, tenantId: null);
        Assert.Equal(HttpStatusCode.Unauthorized, anonymous.Status);

        // GET /api/v1/me trae el idioma guardado
        var me = await server.SendAsync(HttpMethod.Get, "/api/v1/me", null, "en", staff, w.TenantId);
        Assert.Equal(HttpStatusCode.OK, me.Status);
        Assert.Equal("es", me.Body.GetProperty("preferredLang").GetString());
        Assert.Equal("en", me.Body.GetProperty("lang").GetString());   // el idioma de la petición es otro dato
    }
}

/// <summary>
/// Servidor Kestrel de prueba (127.0.0.1, puerto libre) con el DI REAL de la infraestructura sobre la base del mundo y la tubería del API que toca
/// PUT /api/v1/me/language: ExceptionHandlingMiddleware, autenticación de prueba (cabeceras), TenantContextMiddleware, PortalScopeMiddleware y
/// autorización con el 401 en el formato del API. Solo expone el MeController real. Sin trabajos de fondo (se quitan los IHostedService) y sin correo.
/// </summary>
internal sealed class LanguageApiServer : IAsyncDisposable
{
    private readonly WebApplication _app;
    private readonly HttpClient _client;

    private LanguageApiServer(WebApplication app, HttpClient client) { _app = app; _client = client; }

    public static async Task<LanguageApiServer> StartAsync(string connectionString)
    {
        var builder = WebApplication.CreateBuilder(new WebApplicationOptions { EnvironmentName = "Development", ApplicationName = typeof(LanguageApiServer).Assembly.GetName().Name });
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        builder.Logging.ClearProviders();
        builder.Configuration.Sources.Clear();
        builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["ConnectionStrings:Teikem"] = connectionString,
            ["Jwt:Issuer"] = "pruebas", ["Jwt:Audience"] = "pruebas", ["Jwt:SigningKey"] = new string('k', 48),
        });
        var services = builder.Services;
        services.AddTeikemInfrastructure(builder.Configuration);
        services.RemoveAll<IHostedService>();
        services.AddControllers()
            .ConfigureApplicationPartManager(m =>
            {
                m.ApplicationParts.Clear();
                m.ApplicationParts.Add(new AssemblyPart(typeof(MeController).Assembly));
                foreach (var p in m.FeatureProviders.OfType<ControllerFeatureProvider>().ToList()) m.FeatureProviders.Remove(p);
                m.FeatureProviders.Add(new OnlyMeController());
            })
            .AddJsonOptions(o => o.JsonSerializerOptions.DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)
            .AddTeikemProblemResponses();
        services.AddAuthentication(HeaderAuthHandler.Scheme).AddScheme<AuthenticationSchemeOptions, HeaderAuthHandler>(HeaderAuthHandler.Scheme, _ => { });
        services.AddSingleton<IAuthorizationMiddlewareResultHandler, ProblemAuthorizationResultHandler>();
        services.AddAuthorization();

        var app = builder.Build();
        app.UseRouting();
        app.UseMiddleware<ExceptionHandlingMiddleware>();
        app.UseAuthentication();
        app.UseMiddleware<TenantContextMiddleware>();
        app.UseMiddleware<PortalScopeMiddleware>();
        app.UseAuthorization();
        app.MapControllers();
        await app.StartAsync();
        var address = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First();
        return new LanguageApiServer(app, new HttpClient { BaseAddress = new Uri(address) });
    }

    public Task<(HttpStatusCode Status, JsonElement Body)> PutAsync(string json, string acceptLanguage, int? userId, int? tenantId, int? portalClientId = null)
        => SendAsync(HttpMethod.Put, "/api/v1/me/language", json, acceptLanguage, userId, tenantId, portalClientId);

    public async Task<(HttpStatusCode Status, JsonElement Body)> SendAsync(HttpMethod method, string path, string? json, string acceptLanguage, int? userId, int? tenantId, int? portalClientId = null)
    {
        using var request = new HttpRequestMessage(method, path);
        request.Headers.TryAddWithoutValidation("Accept-Language", acceptLanguage);
        if (userId is int uid) request.Headers.TryAddWithoutValidation(HeaderAuthHandler.UserHeader, uid.ToString());
        if (tenantId is int tid) request.Headers.TryAddWithoutValidation(HeaderAuthHandler.TenantHeader, tid.ToString());
        if (portalClientId is int cid) request.Headers.TryAddWithoutValidation(HeaderAuthHandler.PortalClientHeader, cid.ToString());
        if (json is not null) request.Content = new StringContent(json, Encoding.UTF8, "application/json");
        using var response = await _client.SendAsync(request);
        var raw = await response.Content.ReadAsStringAsync();
        return (response.StatusCode, string.IsNullOrEmpty(raw) ? default : JsonDocument.Parse(raw).RootElement.Clone());
    }

    public async ValueTask DisposeAsync()
    {
        _client.Dispose();
        await _app.DisposeAsync();
    }

    private sealed class OnlyMeController : ControllerFeatureProvider
    {
        protected override bool IsController(TypeInfo typeInfo) => typeInfo.AsType() == typeof(MeController);
    }
}

/// <summary>Autenticación de prueba: X-Test-User (sub), X-Test-Tenant (tid) y, para una sesión del portal, X-Test-Portal-Client (kind=PORTAL y cid). Sin X-Test-User, reto 401.</summary>
internal sealed class HeaderAuthHandler(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder)
    : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    public const string Scheme = "TestHeaders";
    public const string UserHeader = "X-Test-User";
    public const string TenantHeader = "X-Test-Tenant";
    public const string PortalClientHeader = "X-Test-Portal-Client";

    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        if (!Request.Headers.TryGetValue(UserHeader, out var user)) return Task.FromResult(AuthenticateResult.NoResult());
        var claims = new List<Claim> { new(TeikemClaims.Subject, user.ToString()) };
        if (Request.Headers.TryGetValue(TenantHeader, out var tenant)) claims.Add(new Claim(TeikemClaims.TenantId, tenant.ToString()));
        if (Request.Headers.TryGetValue(PortalClientHeader, out var client))
        {
            claims.Add(new Claim(TeikemClaims.UserKind, UserKinds.Portal));
            claims.Add(new Claim(TeikemClaims.ClientId, client.ToString()));
        }
        var identity = new ClaimsIdentity(claims, Scheme);
        return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), Scheme)));
    }
}
