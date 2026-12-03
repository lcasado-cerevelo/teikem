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
using Microsoft.AspNetCore.Mvc.ApplicationParts;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Teikem.Api.Auth;
using Teikem.Api.Controllers;
using Teikem.Api.Middleware;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Infrastructure;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Mensajes bilingües — «nadie se queda sin idioma» (decisiones de Luis del 2026-12-02), con SQL Server REAL (se omite sin TEIKEM_TEST_SQLSERVER):
/// <list type="bullet">
/// <item>La sección del 2026-12-02 de logistica-db-update.sql sobre una base DESECHABLE propia armada como producción antes de la sección (estructura,
/// seed y el update.sql hasta la sección anterior), con filas viejas en NULL de cada tipo: las llena con el idioma que toca, deja las tres columnas
/// NOT NULL DEFAULT 'es' con sus CHECK y, corrida dos veces, no cambia nada.</item>
/// <item>Cada alta (usuario del personal, chofer, acceso al portal, cliente y compañía con su administrador) toma el idioma de la compañía (o del cliente)
/// y respeta el que se le dé; un valor que no es «es»/«en» da 400 bilingüe.</item>
/// <item>El personal cambia el idioma del cliente por HTTP (PATCH /api/v1/clients/{id}/profile con el ClientsController real): con clients.update 200 y
/// bitácora, sin él 403, el administrador de la plataforma 200, un valor inválido 400 en los dos idiomas.</item>
/// <item>El inicio de sesión con un idioma inconsistente (los CHECK se apagan solo para esa prueba): compañía → navegador → «es».</item>
/// </list>
/// Nunca hay correo: la configuración de las pruebas no tiene llave de Brevo (el emisor solo deja constancia en el log) y no se levantan trabajos de fondo.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class LanguageForEveryoneSqlTests(RealOrdersFixture fx)
{
    private const string Marker = "2026-12-02 — Mensajes bilingües: nadie se queda sin idioma";

    private static string UpdateSql()
        => File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");

    private static int SectionStart(string sql)
    {
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección «nadie se queda sin idioma» en logistica-db-update.sql.");
        return sql.LastIndexOf("/* ----", at, StringComparison.Ordinal);
    }

    private static IReadOnlyList<string> Batches()
    {
        var sql = UpdateSql();
        return Regex.Split(SqlSections.From(sql, SectionStart(sql)), @"^\s*GO\s*$", RegexOptions.Multiline).Select(b => b.Trim())
            .Where(b => Regex.Replace(Regex.Replace(b, @"/\*.*?\*/", string.Empty, RegexOptions.Singleline), @"--[^\n]*", string.Empty).Trim().Length > 0).ToList();
    }

    /// <summary>Corre la sección «nadie se queda sin idioma» (también la usa <see cref="PreferredLanguageSqlTests"/> para dejar la base compartida como en producción).</summary>
    internal static async Task RunSectionAsync(string connectionString)
    {
        await using var c = new SqlConnection(connectionString);
        await c.OpenAsync();
        foreach (var batch in Batches())
        {
            await using var cmd = c.CreateCommand();
            cmd.CommandText = batch;
            cmd.CommandTimeout = 120;
            await cmd.ExecuteNonQueryAsync();
        }
    }

    // ================================================================ la sección SQL sobre una base desechable

    [SqlServerFact]
    public async Task The_section_fills_every_missing_language_makes_the_columns_not_null_and_running_it_twice_changes_nothing()
    {
        var server = Environment.GetEnvironmentVariable(TenantIsolationSqlServerFixture.EnvVar)!;
        var database = "Teikem_langall_" + Guid.NewGuid().ToString("N")[..12];
        var cs = new SqlConnectionStringBuilder(server) { InitialCatalog = database }.ConnectionString;
        var temp = Path.Combine(Path.GetTempPath(), database);
        Directory.CreateDirectory(temp);
        try
        {
            // 1) la base como estaba en producción ANTES de esta sección (con F2: columnas nulas y filas viejas en NULL)
            var sql = UpdateSql();
            var before = Path.Combine(temp, "logistica-db-update.sql");
            await File.WriteAllTextAsync(before, sql[..SectionStart(sql)]);
            var design = Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño");
            var runner = new SqlScriptRunner(cs, NullLogger.Instance);
            await runner.EnsureDatabaseAsync();
            await runner.ApplyAsync(new List<SqlScript>
            {
                new("logistica-db-estructura.sql", Path.Combine(design, "logistica-db-estructura.sql")),
                new("logistica-db-seed.sql", Path.Combine(design, "logistica-db-seed.sql")),
                new("logistica-db-update.sql", before),
            });
            Assert.True(await ScalarAsync<bool>(cs, "SELECT is_nullable FROM sys.columns WHERE object_id = OBJECT_ID('dbo.AspNetUsers') AND name = 'PreferredLang'"));
            Assert.True(await ScalarAsync<bool>(cs, "SELECT is_nullable FROM sys.columns WHERE object_id = OBJECT_ID('dbo.Client') AND name = 'NoticeLang'"));

            // 2) filas viejas de cada tipo
            async Task<int> Id(string q) => await ScalarAsync<int>(cs, q);
            Task<int> Status(string domain, string code) => Id($"SELECT StatusCodeId FROM dbo.StatusCode WHERE Entity = N'{domain}' AND InternalCode = N'{code}'");
            var clientActive = await Status(StatusDomains.ClientStatus, ClientStatuses.Active);
            var driverActive = await Status(StatusDomains.DriverStatus, DriverStatuses.Active);
            var memberActive = await Status(StatusDomains.MembershipStatus, MembershipStatuses.Active);
            var portalActive = await Status(StatusDomains.PortalUserStatus, PortalUserStatuses.Active);
            var portalRole = await Id($"SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = N'{LookupDomains.PortalRole}' AND InternalCode = N'{PortalRoles.ClientAdmin}'");

            async Task<int> Tenant(string name, string lang) => await Id($"INSERT dbo.Tenant (Name, DefaultLangCode) OUTPUT INSERTED.TenantId VALUES (N'{name}', '{lang}')");
            var tEn = await Tenant("Compañía EN", "en");
            var tEs = await Tenant("Compañía ES", "es");
            var tUpper = await Tenant("Compañía EN mayúsculas", "EN");
            var tBad = await Tenant("Compañía fr", "fr");

            async Task<int> Client(int tenantId, string code, string? lang) => await Id($"""
                INSERT dbo.Client (TenantId, Code, Name, StatusCodeId, NoticeLang) OUTPUT INSERTED.ClientId
                VALUES ({tenantId}, N'{code}', N'Cliente {code}', {clientActive}, {(lang is null ? "NULL" : $"'{lang}'")})
                """);
            var cEnNull = await Client(tEn, "EN-NULL", null);
            var cEsNull = await Client(tEs, "ES-NULL", null);
            var cUpper = await Client(tEs, "UPPER", "EN");
            var cBad = await Client(tEn, "BAD", "fr");
            var cKeep = await Client(tEn, "KEEP", "es");
            var cBadTenant = await Client(tBad, "TBAD", null);

            async Task<int> User(string name, int? defaultTenant, string? lang) => await Id($"""
                INSERT dbo.AspNetUsers (UserName, NormalizedUserName, Email, NormalizedEmail, EmailConfirmed, PasswordHash, SecurityStamp, ConcurrencyStamp, PhoneNumberConfirmed,
                    TwoFactorEnabled, LockoutEnabled, AccessFailedCount, FullName, DefaultTenantId, IsActive, CreatedAtUtc, IsPlatformAdmin, OnboardingRequired, MustChangePassword, LockoutLevel, PreferredLang)
                OUTPUT INSERTED.Id
                VALUES (N'{name}', N'{name.ToUpperInvariant()}', N'{name}@pruebas.invalid', N'{name.ToUpperInvariant()}@PRUEBAS.INVALID', 1, N'x', N'x', N'x', 0, 0, 0, 0,
                    N'{name}', {(defaultTenant?.ToString() ?? "NULL")}, 1, SYSUTCDATETIME(), 0, 0, 0, 0, {(lang is null ? "NULL" : $"N'{lang}'")})
                """);
            var uStaffEn = await User("staff-en", tEn, null);                 // su compañía predeterminada (en)
            var uMember = await User("member", null, null);                   // sin compañía predeterminada: la de su membresía (EN → en)
            await Id($"INSERT dbo.UserTenant (UserId, TenantId, IsDefault, StatusCodeId) OUTPUT INSERTED.UserTenantId VALUES ({uMember}, {tUpper}, 0, {memberActive})");
            var uNothing = await User("nothing", null, null);                 // nada: es
            var uPortal = await User("portal", tEs, null);                    // del portal: el idioma del cliente (BAD → el de su compañía, en) gana a su compañía (es)
            await Id($"INSERT dbo.PortalUser (TenantId, ClientId, UserId, Email, RoleLookupId, StatusCodeId) OUTPUT INSERTED.PortalUserId VALUES ({tEn}, {cBad}, {uPortal}, N'portal@pruebas.invalid', {portalRole}, {portalActive})");
            var uKeep = await User("keep", tEn, "es");                        // ya eligió: no se toca

            async Task<int> Driver(int tenantId, string code, string? lang) => await Id($"""
                INSERT dbo.Driver (TenantId, EmployeeCode, FullName, StatusCodeId, PreferredLang) OUTPUT INSERTED.DriverId
                VALUES ({tenantId}, N'{code}', N'Chofer {code}', {driverActive}, {(lang is null ? "NULL" : $"N'{lang}'")})
                """);
            var dEn = await Driver(tEn, "D-EN", null);
            var dEs = await Driver(tEs, "D-ES", null);
            var dKeep = await Driver(tEn, "D-KEEP", "es");

            // 3) la sección, dos veces
            await RunSectionAsync(cs);
            var first = await SnapshotAsync(cs);
            await RunSectionAsync(cs);
            Assert.Equal(first, await SnapshotAsync(cs));   // la segunda corrida no cambia nada

            async Task<string?> Lang(string table, string column, string key, int id) => await ScalarAsync<string?>(cs, $"SELECT {column} FROM dbo.{table} WHERE {key} = {id}");
            Assert.Equal(("en", "es", "en", "es"), (await Lang("Tenant", "DefaultLangCode", "TenantId", tEn), await Lang("Tenant", "DefaultLangCode", "TenantId", tEs),
                await Lang("Tenant", "DefaultLangCode", "TenantId", tUpper), await Lang("Tenant", "DefaultLangCode", "TenantId", tBad)));
            Assert.Equal(("en", "es", "en", "en", "es", "es"), (await Lang("Client", "NoticeLang", "ClientId", cEnNull), await Lang("Client", "NoticeLang", "ClientId", cEsNull),
                await Lang("Client", "NoticeLang", "ClientId", cUpper), await Lang("Client", "NoticeLang", "ClientId", cBad), await Lang("Client", "NoticeLang", "ClientId", cKeep),
                await Lang("Client", "NoticeLang", "ClientId", cBadTenant)));
            Assert.Equal(("en", "en", "es", "en", "es"), (await Lang("AspNetUsers", "PreferredLang", "Id", uStaffEn), await Lang("AspNetUsers", "PreferredLang", "Id", uMember),
                await Lang("AspNetUsers", "PreferredLang", "Id", uNothing), await Lang("AspNetUsers", "PreferredLang", "Id", uPortal), await Lang("AspNetUsers", "PreferredLang", "Id", uKeep)));
            Assert.Equal(("en", "es", "es"), (await Lang("Driver", "PreferredLang", "DriverId", dEn), await Lang("Driver", "PreferredLang", "DriverId", dEs),
                await Lang("Driver", "PreferredLang", "DriverId", dKeep)));

            // 4) estructura: NOT NULL, DEFAULT 'es' y CHECK en las tres columnas; CHECK en la compañía; nadie quedó sin idioma
            foreach (var (table, column) in new[] { ("AspNetUsers", "PreferredLang"), ("Driver", "PreferredLang"), ("Client", "NoticeLang") })
            {
                Assert.False(await ScalarAsync<bool>(cs, $"SELECT is_nullable FROM sys.columns WHERE object_id = OBJECT_ID('dbo.{table}') AND name = '{column}'"));
                Assert.Contains("'es'", await ScalarAsync<string>(cs, $"SELECT definition FROM sys.default_constraints WHERE parent_object_id = OBJECT_ID('dbo.{table}') AND parent_column_id = COLUMNPROPERTY(OBJECT_ID('dbo.{table}'), '{column}', 'ColumnId')"));
                Assert.Equal(1, await ScalarAsync<int>(cs, $"SELECT COUNT(*) FROM sys.check_constraints WHERE parent_object_id = OBJECT_ID('dbo.{table}') AND definition LIKE '%{column}%' AND definition LIKE '%Latin1_General_BIN%'"));
                Assert.Equal(0, await ScalarAsync<int>(cs, $"SELECT COUNT(*) FROM dbo.{table} WHERE {column} IS NULL OR {column} COLLATE Latin1_General_BIN NOT IN ('es', 'en')"));
            }
            Assert.Equal(1, await ScalarAsync<int>(cs, "SELECT COUNT(*) FROM sys.check_constraints WHERE name = 'CK_Tenant_DefaultLangCode'"));

            // 5) lo que entra después: sin idioma toma 'es'; NULL u otro valor los rechaza la base
            Assert.Equal(515, await ErrorAsync(cs, $"UPDATE dbo.AspNetUsers SET PreferredLang = NULL WHERE Id = {uStaffEn}"));
            Assert.Equal(515, await ErrorAsync(cs, $"UPDATE dbo.Client SET NoticeLang = NULL WHERE ClientId = {cEnNull}"));
            Assert.Equal(515, await ErrorAsync(cs, $"UPDATE dbo.Driver SET PreferredLang = NULL WHERE DriverId = {dEn}"));
            Assert.Equal(547, await ErrorAsync(cs, $"UPDATE dbo.Client SET NoticeLang = 'fr' WHERE ClientId = {cEnNull}"));
            Assert.Equal(547, await ErrorAsync(cs, $"UPDATE dbo.Client SET NoticeLang = 'EN' WHERE ClientId = {cEnNull}"));
            Assert.Equal(547, await ErrorAsync(cs, $"UPDATE dbo.Tenant SET DefaultLangCode = 'fr' WHERE TenantId = {tEn}"));
            Assert.Equal(547, await ErrorAsync(cs, $"UPDATE dbo.AspNetUsers SET PreferredLang = N'EN' WHERE Id = {uStaffEn}"));
            var omitted = await Id($"INSERT dbo.Client (TenantId, Code, Name, StatusCodeId) OUTPUT INSERTED.ClientId VALUES ({tEn}, N'NEW', N'Cliente nuevo', {clientActive})");
            Assert.Equal("es", await Lang("Client", "NoticeLang", "ClientId", omitted));
            var omittedDriver = await Id($"INSERT dbo.Driver (TenantId, EmployeeCode, FullName, StatusCodeId) OUTPUT INSERTED.DriverId VALUES ({tEn}, N'D-NEW', N'Chofer nuevo', {driverActive})");
            Assert.Equal("es", await Lang("Driver", "PreferredLang", "DriverId", omittedDriver));
        }
        finally
        {
            SqlConnection.ClearAllPools();
            var master = new SqlConnectionStringBuilder(server) { InitialCatalog = "master" }.ConnectionString;
            await using (var c = new SqlConnection(master))
            {
                await c.OpenAsync();
                await using var cmd = c.CreateCommand();
                cmd.CommandText = $"IF DB_ID('{database}') IS NOT NULL BEGIN ALTER DATABASE [{database}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [{database}]; END";
                await cmd.ExecuteNonQueryAsync();
            }
            try { Directory.Delete(temp, recursive: true); } catch (IOException) { }
        }
    }

    /// <summary>Todos los idiomas de la base, ordenados: dos fotos iguales = no cambió nada.</summary>
    private static async Task<string> SnapshotAsync(string cs)
    {
        var sb = new StringBuilder();
        await using var c = new SqlConnection(cs);
        await c.OpenAsync();
        foreach (var q in new[]
        {
            "SELECT TenantId, DefaultLangCode FROM dbo.Tenant ORDER BY TenantId",
            "SELECT ClientId, NoticeLang FROM dbo.Client ORDER BY ClientId",
            "SELECT Id, PreferredLang FROM dbo.AspNetUsers ORDER BY Id",
            "SELECT DriverId, PreferredLang FROM dbo.Driver ORDER BY DriverId",
            "SELECT name, definition FROM sys.check_constraints WHERE name IN ('CK_Tenant_DefaultLangCode', 'CK_Client_NoticeLang', 'CK_AspNetUsers_PreferredLang', 'CK_Driver_PreferredLang') ORDER BY name",
            "SELECT OBJECT_NAME(parent_object_id), name, definition FROM sys.default_constraints WHERE name IN ('DF_Client_NoticeLang', 'DF_AspNetUsers_PreferredLang', 'DF_Driver_PreferredLang') ORDER BY name",
        })
        {
            await using var cmd = c.CreateCommand();
            cmd.CommandText = q;
            await using var r = await cmd.ExecuteReaderAsync();
            while (await r.ReadAsync())
            {
                for (var i = 0; i < r.FieldCount; i++) sb.Append(r.IsDBNull(i) ? "∅" : Convert.ToString(r.GetValue(i))).Append('|');
                sb.AppendLine();
            }
        }
        return sb.ToString();
    }

    private static async Task<T> ScalarAsync<T>(string cs, string sql)
    {
        await using var c = new SqlConnection(cs);
        await c.OpenAsync();
        await using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        var v = await cmd.ExecuteScalarAsync();
        return v is null or DBNull ? default! : (T)Convert.ChangeType(v, Nullable.GetUnderlyingType(typeof(T)) ?? typeof(T));
    }

    private static async Task<int> ErrorAsync(string cs, string sql)
    {
        try
        {
            await using var c = new SqlConnection(cs);
            await c.OpenAsync();
            await using var cmd = c.CreateCommand();
            cmd.CommandText = sql;
            await cmd.ExecuteNonQueryAsync();
            return 0;
        }
        catch (SqlException e) { return e.Number; }
    }

    // ================================================================ altas: el idioma de la compañía salvo que se dé uno

    private static async Task SetCompanyLangAsync(RealWorld w, string lang) => await w.ExecAsync($"UPDATE dbo.Tenant SET DefaultLangCode = '{lang}' WHERE TenantId = {w.TenantId}");

    private static Task<string?> UserLangAsync(RealWorld w, int userId) => w.ScalarAsync<string?>($"SELECT PreferredLang FROM dbo.AspNetUsers WHERE Id = {userId}");

    private static void AssertInvalidLanguage(ValidationException e, string field)
    {
        Assert.Equal(PreferredLanguageRules.InvalidMessage, e.Message);
        Assert.Equal(PreferredLanguageRules.InvalidMessage, Assert.Single(e.Errors![field]));
    }

    [SqlServerFact]
    public async Task A_new_staff_user_takes_the_company_language_unless_one_is_given()
    {
        var w = await fx.NewWorldAsync("Idioma alta usuario", products: 1);
        await SetCompanyLangAsync(w, "en");
        await using var s = w.Scope();
        var users = s.Get<UserAdminService>();
        var plain = await users.CreateUserCoreAsync(new UserCreateRequest($"nuevo{w.TenantId}@pruebas.invalid", "Nuevo", null, null, null), default);
        Assert.Equal("en", await UserLangAsync(w, plain.User.Id));   // sin idioma: el de la compañía (en), no el 'es' por omisión
        var chosen = await users.CreateUserCoreAsync(new UserCreateRequest($"elegido{w.TenantId}@pruebas.invalid", "Elegido", null, null, null, PreferredLang: " ES "), default);
        Assert.Equal("es", await UserLangAsync(w, chosen.User.Id));
        AssertInvalidLanguage(await Assert.ThrowsAsync<ValidationException>(() =>
            users.CreateUserCoreAsync(new UserCreateRequest($"malo{w.TenantId}@pruebas.invalid", "Malo", null, null, null, PreferredLang: "fr"), default)), "preferredLang");
        Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.AspNetUsers WHERE Email = N'malo{w.TenantId}@pruebas.invalid'"));   // nada se creó
    }

    [SqlServerFact]
    public async Task A_new_driver_takes_the_company_language_unless_one_is_given()
    {
        var w = await fx.NewWorldAsync("Idioma alta chofer", products: 1);
        await SetCompanyLangAsync(w, "en");
        await using var s = w.Scope();
        var drivers = s.Get<DriverService>();
        var plain = await drivers.CreateAsync(new DriverCreateRequest("LANG-1", "Chofer Uno"), default);
        var chosen = await drivers.CreateAsync(new DriverCreateRequest("LANG-2", "Chofer Dos", PreferredLang: "es"), default);
        Assert.Equal("en", await w.ScalarAsync<string>($"SELECT PreferredLang FROM dbo.Driver WHERE DriverId = {plain.Id}"));
        Assert.Equal("es", await w.ScalarAsync<string>($"SELECT PreferredLang FROM dbo.Driver WHERE DriverId = {chosen.Id}"));
        AssertInvalidLanguage(await Assert.ThrowsAsync<ValidationException>(() => drivers.CreateAsync(new DriverCreateRequest("LANG-3", "Chofer Tres", PreferredLang: "en-US"), default)), "preferredLang");
        // el resolver ya no necesita un NULL: decide la ficha del chofer
        Assert.Equal("en", await s.Get<ILanguageResolver>().ForDriverAsync(plain.Id));
        Assert.Equal("es", await s.Get<ILanguageResolver>().ForDriverAsync(chosen.Id));
    }

    [SqlServerFact]
    public async Task The_driver_language_can_be_changed_with_the_patch_and_the_detail_returns_it()
    {
        var w = await fx.NewWorldAsync("Idioma cambio chofer", products: 1);
        await using var s = w.Scope();
        var drivers = s.Get<DriverService>();
        var d = await drivers.CreateAsync(new DriverCreateRequest("LANG-9", "Chofer Nueve"), default);
        Assert.Equal("es", d.PreferredLang);
        var changed = await drivers.UpdateAsync(d.PublicId, new DriverPatchRequest(PreferredLang: " EN ", RowVersion: d.RowVersion), default);
        Assert.Equal("en", changed.PreferredLang);
        Assert.Equal("en", await w.ScalarAsync<string>($"SELECT PreferredLang FROM dbo.Driver WHERE DriverId = {d.Id}"));
        Assert.Equal("en", await s.Get<ILanguageResolver>().ForDriverAsync(d.Id));
        // sin idioma en el cuerpo no cambia; uno inválido es 400 y no toca nada
        var same = await drivers.UpdateAsync(d.PublicId, new DriverPatchRequest(FullName: "Chofer Nueve B", RowVersion: changed.RowVersion), default);
        Assert.Equal("en", same.PreferredLang);
        AssertInvalidLanguage(await Assert.ThrowsAsync<ValidationException>(() => drivers.UpdateAsync(d.PublicId, new DriverPatchRequest(PreferredLang: "fr", RowVersion: same.RowVersion), default)), "preferredLang");
        Assert.Equal("en", await w.ScalarAsync<string>($"SELECT PreferredLang FROM dbo.Driver WHERE DriverId = {d.Id}"));
    }

    [SqlServerFact]
    public async Task A_new_portal_account_takes_the_client_language_unless_one_is_given()
    {
        var w = await fx.NewWorldAsync("Idioma alta portal", products: 1);
        await SetCompanyLangAsync(w, "en");
        await w.ExecAsync($"UPDATE dbo.Client SET NoticeLang = 'es' WHERE ClientId = {w.ClientId}");   // el cliente en español, la compañía en inglés
        await using var s = w.Scope();
        var portal = s.Get<PortalUserService>();
        var plain = await portal.InviteAsync(w.ClientPublicId, new PortalInviteRequest($"invitado{w.TenantId}@pruebas.invalid", "Invitado", PortalRoles.ClientAdmin), default);
        var chosen = await portal.InviteAsync(w.ClientPublicId, new PortalInviteRequest($"ingles{w.TenantId}@pruebas.invalid", "Inglés", PortalRoles.ClientAdmin, PreferredLang: "EN"), default);
        var plainId = await w.ScalarAsync<int>($"SELECT Id FROM dbo.AspNetUsers WHERE Email = N'invitado{w.TenantId}@pruebas.invalid'");
        var chosenId = await w.ScalarAsync<int>($"SELECT Id FROM dbo.AspNetUsers WHERE Email = N'ingles{w.TenantId}@pruebas.invalid'");
        Assert.Equal("es", await UserLangAsync(w, plainId));    // el del cliente, no el de la compañía
        Assert.Equal("en", await UserLangAsync(w, chosenId));   // el explícito
        Assert.NotNull(plain.User);
        Assert.NotNull(chosen.User);
        AssertInvalidLanguage(await Assert.ThrowsAsync<ValidationException>(() =>
            portal.InviteAsync(w.ClientPublicId, new PortalInviteRequest($"malo{w.TenantId}@pruebas.invalid", "Malo", PortalRoles.ClientAdmin, PreferredLang: "pt"), default)), "preferredLang");
        Assert.Equal("es", await s.Get<ILanguageResolver>().ForUserAsync(plainId, w.TenantId, w.ClientId));
    }

    [SqlServerFact]
    public async Task A_new_client_takes_the_company_language_unless_one_is_given()
    {
        var w = await fx.NewWorldAsync("Idioma alta cliente", products: 1);
        await SetCompanyLangAsync(w, "en");
        await using var s = w.Scope();
        var clients = s.Get<ClientService>();
        var plain = await clients.CreateAsync(new ClientCreateRequest(null, "Cliente Idioma Uno", null, null, null, null, null, null), default);
        var chosen = await clients.CreateAsync(new ClientCreateRequest(null, "Cliente Idioma Dos", null, null, null, null, null, null, NoticeLang: "es"), default);
        Assert.Equal("en", plain.NoticeLang);
        Assert.Equal("es", chosen.NoticeLang);
        Assert.Equal("en", await w.ScalarAsync<string>($"SELECT NoticeLang FROM dbo.Client WHERE ClientId = {plain.Id}"));
        AssertInvalidLanguage(await Assert.ThrowsAsync<ValidationException>(() =>
            clients.CreateAsync(new ClientCreateRequest(null, "Cliente Idioma Malo", null, null, null, null, null, null, NoticeLang: "fr"), default)), "noticeLang");
        Assert.Equal("es", await s.Get<ILanguageResolver>().ForClientAsync(chosen.Id));   // el del cliente aunque la compañía esté en inglés
    }

    [SqlServerFact]
    public async Task A_new_company_has_a_language_es_by_default_and_its_first_admin_takes_it()
    {
        var w = await fx.NewWorldAsync("Idioma alta compañía", products: 1);
        await using var s = w.Scope();
        var provisioning = s.Get<ProvisioningService>();
        var n = Guid.NewGuid().ToString("N")[..8];
        var en = await provisioning.ProvisionAsync(new TenantProvisionRequest($"Company EN {n}", null, null, " EN ", null, AdminEmail: $"admin-en-{n}@pruebas.invalid", AdminFullName: "Admin EN"), default, fromScreen: false);
        Assert.Equal("en", await w.ScalarAsync<string>($"SELECT DefaultLangCode FROM dbo.Tenant WHERE TenantId = {en.Tenant.Id}"));
        Assert.Equal("en", await UserLangAsync(w, en.AdminUserId!.Value));
        var plain = await provisioning.ProvisionAsync(new TenantProvisionRequest($"Compañía {n}", null, null, null, null, AdminEmail: $"admin-es-{n}@pruebas.invalid", AdminFullName: "Admin ES"), default, fromScreen: false);
        Assert.Equal("es", await w.ScalarAsync<string>($"SELECT DefaultLangCode FROM dbo.Tenant WHERE TenantId = {plain.Tenant.Id}"));
        Assert.Equal("es", await UserLangAsync(w, plain.AdminUserId!.Value));
        AssertInvalidLanguage(await Assert.ThrowsAsync<ValidationException>(() =>
            provisioning.ProvisionAsync(new TenantProvisionRequest($"Compagnie {n}", null, null, "fr", null), default, fromScreen: false)), "defaultLangCode");
        Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.Tenant WHERE Name = N'Compagnie {n}'"));

        // y la compañía lo cambia en sus ajustes: «es»/«en» sí, otro valor 400 (antes aceptaba cualquier código de 2 letras)
        await using var asTenant = fx.Scope(en.Tenant.Id, w.UserId);
        var settings = asTenant.Get<TenantService>();
        var empty = new TenantSettingsUpdateRequest(null, null, null, "es", null, null, null, null, null, null, null);
        Assert.Equal("es", (await settings.UpdateSettingsAsync(empty, default)).DefaultLangCode);
        AssertInvalidLanguage(await Assert.ThrowsAsync<ValidationException>(() => settings.UpdateSettingsAsync(empty with { DefaultLangCode = "pt" }, default)), "defaultLangCode");
        Assert.Equal("es", await w.ScalarAsync<string>($"SELECT DefaultLangCode FROM dbo.Tenant WHERE TenantId = {en.Tenant.Id}"));
    }

    // ================================================================ el inicio de sesión con un dato inconsistente

    [SqlServerFact]
    public async Task A_login_with_an_inconsistent_language_takes_the_company_then_the_browser_then_spanish()
    {
        var w = await fx.NewWorldAsync("Idioma login roto", products: 1);
        var (company, companyEmail) = await PreferredLanguageSqlTests.NewLoginUserAsync(w, "roto", preferredLang: null);
        var (browser, browserEmail) = await PreferredLanguageSqlTests.NewLoginUserAsync(w, "nav", preferredLang: null);
        var (none, noneEmail) = await PreferredLanguageSqlTests.NewLoginUserAsync(w, "nada", preferredLang: null);
        // un dato que la base ya no deja entrar: se apagan los CHECK solo para esta prueba y se vuelven a encender (con verificación) al final
        await w.ExecAsync("ALTER TABLE dbo.AspNetUsers NOCHECK CONSTRAINT CK_AspNetUsers_PreferredLang; ALTER TABLE dbo.Tenant NOCHECK CONSTRAINT CK_Tenant_DefaultLangCode;");
        try
        {
            await w.ExecAsync($"UPDATE dbo.AspNetUsers SET PreferredLang = N'' WHERE Id IN ({company}, {browser}, {none}); UPDATE dbo.Tenant SET DefaultLangCode = 'en' WHERE TenantId = {w.TenantId};");
            var r1 = await PreferredLanguageSqlTests.LoginAsync(w, companyEmail, "es");   // la compañía (en) gana a la pantalla (es)
            Assert.Equal("ok", r1.Status);
            Assert.Equal("en", r1.Tokens!.PreferredLang);
            Assert.Equal("en", await UserLangAsync(w, company));

            await w.ExecAsync($"UPDATE dbo.Tenant SET DefaultLangCode = 'xx' WHERE TenantId = {w.TenantId}");   // la compañía tampoco tiene uno válido
            Assert.Equal("en", (await PreferredLanguageSqlTests.LoginAsync(w, browserEmail, "en")).Tokens!.PreferredLang);   // el del navegador
            Assert.Equal("en", await UserLangAsync(w, browser));
            Assert.Equal("es", (await PreferredLanguageSqlTests.LoginAsync(w, noneEmail, lang: null)).Tokens!.PreferredLang);   // ni eso: español
            Assert.Equal("es", await UserLangAsync(w, none));

            // y una vez reparado, ningún inicio de sesión lo vuelve a tocar
            Assert.Equal("en", (await PreferredLanguageSqlTests.LoginAsync(w, browserEmail, "es")).Tokens!.PreferredLang);
        }
        finally
        {
            await w.ExecAsync($"""
                UPDATE dbo.Tenant SET DefaultLangCode = 'es' WHERE TenantId = {w.TenantId};
                UPDATE dbo.AspNetUsers SET PreferredLang = N'es' WHERE PreferredLang COLLATE Latin1_General_BIN NOT IN (N'es', N'en');
                ALTER TABLE dbo.AspNetUsers WITH CHECK CHECK CONSTRAINT CK_AspNetUsers_PreferredLang; ALTER TABLE dbo.Tenant WITH CHECK CHECK CONSTRAINT CK_Tenant_DefaultLangCode;
                """);
        }
    }

    // ================================================================ el personal cambia el idioma del cliente (HTTP)

    [SqlServerFact]
    public async Task The_staff_changes_the_client_language_with_clients_update_the_platform_admin_too_and_without_it_403()
    {
        var w = await fx.NewWorldAsync("Idioma cliente personal", products: 1);
        var admin = await UserWithPermissionsAsync(w, "adm", PermissionCatalog.ClientsRead, PermissionCatalog.ClientsUpdate);
        var reader = await UserWithPermissionsAsync(w, "lec", PermissionCatalog.ClientsRead);
        var platform = await w.AddUserAsync("plat");
        await using var server = await ClientsApiServer.StartAsync(w.ConnectionString);
        var path = $"/api/v1/clients/{w.ClientPublicId}/profile";
        Assert.Equal("es", await w.ScalarAsync<string>($"SELECT NoticeLang FROM dbo.Client WHERE ClientId = {w.ClientId}"));

        // administrador de la compañía (clients.update): 200, la ficha lo trae y queda en la bitácora del cliente
        var ok = await server.SendAsync(HttpMethod.Patch, path, "{\"noticeLang\":\"en\"}", "es", admin, w.TenantId);
        Assert.Equal(HttpStatusCode.OK, ok.Status);
        Assert.Equal("en", ok.Body.GetProperty("noticeLang").GetString());
        Assert.Equal("en", await w.ScalarAsync<string>($"SELECT NoticeLang FROM dbo.Client WHERE ClientId = {w.ClientId}"));
        Assert.Equal(1, await w.ScalarAsync<int>($"""
            SELECT COUNT(*) FROM dbo.AuditLog a JOIN dbo.LookupCode l ON l.LookupCodeId = a.EntityTypeLookupId
            WHERE a.TenantId = {w.TenantId} AND l.InternalCode = N'{EntityTypes.Client}' AND a.EntityId = {w.ClientId} AND a.UserId = {admin} AND a.ChangesJson LIKE N'%NoticeLang%'
            """));
        var read = await server.SendAsync(HttpMethod.Get, $"/api/v1/clients/{w.ClientPublicId}", null, "es", reader, w.TenantId);
        Assert.Equal(HttpStatusCode.OK, read.Status);
        Assert.Equal("en", read.Body.GetProperty("noticeLang").GetString());   // la ficha lo muestra a quien solo lee

        // sin clients.update: 403 y nada cambia
        var denied = await server.SendAsync(HttpMethod.Patch, path, "{\"noticeLang\":\"es\"}", "es", reader, w.TenantId);
        Assert.Equal(HttpStatusCode.Forbidden, denied.Status);
        Assert.Equal("en", await w.ScalarAsync<string>($"SELECT NoticeLang FROM dbo.Client WHERE ClientId = {w.ClientId}"));

        // valor inválido: 400 bilingüe en noticeLang, nada cambia
        var badEs = await server.SendAsync(HttpMethod.Patch, path, "{\"noticeLang\":\"fr\"}", "es", admin, w.TenantId);
        Assert.Equal(HttpStatusCode.BadRequest, badEs.Status);
        Assert.Equal("validation", badEs.Body.GetProperty("code").GetString());
        Assert.Equal(PreferredLanguageRules.InvalidMessage, badEs.Body.GetProperty("errors").GetProperty("noticeLang")[0].GetString());
        var badEn = await server.SendAsync(HttpMethod.Patch, path, "{\"noticeLang\":\"en-US\"}", "en", admin, w.TenantId);
        Assert.Equal(HttpStatusCode.BadRequest, badEn.Status);
        Assert.Equal("The language must be \"es\" (Spanish) or \"en\" (English).", badEn.Body.GetProperty("title").GetString());
        Assert.Equal("en", await w.ScalarAsync<string>($"SELECT NoticeLang FROM dbo.Client WHERE ClientId = {w.ClientId}"));

        // sin noticeLang: sin cambio
        Assert.Equal("en", (await server.SendAsync(HttpMethod.Patch, path, "{\"legalName\":\"Farmacia Uno, Inc.\"}", "es", admin, w.TenantId)).Body.GetProperty("noticeLang").GetString());

        // el administrador de la plataforma (lo tiene todo): 200
        var byPlatform = await server.SendAsync(HttpMethod.Patch, path, "{\"noticeLang\":\"es\"}", "en", platform, w.TenantId, platformAdmin: true);
        Assert.Equal(HttpStatusCode.OK, byPlatform.Status);
        Assert.Equal("es", await w.ScalarAsync<string>($"SELECT NoticeLang FROM dbo.Client WHERE ClientId = {w.ClientId}"));
    }

    /// <summary>Una persona de la compañía con un rol propio que solo tiene los permisos dados.</summary>
    private static async Task<int> UserWithPermissionsAsync(RealWorld w, string name, params string[] permissions)
    {
        var userId = await w.AddUserAsync(name);
        var codes = string.Join(", ", permissions.Select(p => $"N'{p}'"));
        await w.ExecAsync($"""
            INSERT dbo.UserTenant (UserId, TenantId, IsDefault, StatusCodeId, MfaRequired)
            SELECT {userId}, {w.TenantId}, 1, s.StatusCodeId, 0 FROM dbo.StatusCode s WHERE s.Entity = N'{StatusDomains.MembershipStatus}' AND s.InternalCode = N'{MembershipStatuses.Active}';
            DECLARE @role INT;
            INSERT dbo.Role (TenantId, Name, IsActive, IsSystem) VALUES ({w.TenantId}, N'Rol {name}', 1, 0);
            SET @role = SCOPE_IDENTITY();
            INSERT dbo.RolePermission (RoleId, PermissionId) SELECT @role, PermissionId FROM dbo.Permission WHERE Code IN ({codes});
            INSERT dbo.UserRole (UserId, RoleId, TenantId) VALUES ({userId}, @role, {w.TenantId});
            """);
        return userId;
    }
}

/// <summary>
/// Servidor Kestrel de prueba (127.0.0.1, puerto libre) con el DI REAL de la infraestructura y la tubería del API que toca el ClientsController:
/// ExceptionHandlingMiddleware, autenticación de prueba (cabeceras), TenantContextMiddleware y autorización con las políticas reales de
/// [RequirePermission] (PermissionPolicyProvider + PermissionHandler) y [RequireModule]. Sin trabajos de fondo y sin correo (configuración vacía).
/// </summary>
internal sealed class ClientsApiServer : IAsyncDisposable
{
    private readonly WebApplication _app;
    private readonly HttpClient _client;

    private ClientsApiServer(WebApplication app, HttpClient client) { _app = app; _client = client; }

    public static async Task<ClientsApiServer> StartAsync(string connectionString)
    {
        var builder = WebApplication.CreateBuilder(new WebApplicationOptions { EnvironmentName = "Development", ApplicationName = typeof(ClientsApiServer).Assembly.GetName().Name });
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
                m.ApplicationParts.Add(new AssemblyPart(typeof(ClientsController).Assembly));
                foreach (var p in m.FeatureProviders.OfType<ControllerFeatureProvider>().ToList()) m.FeatureProviders.Remove(p);
                m.FeatureProviders.Add(new OnlyClientsController());
            })
            .AddJsonOptions(o => o.JsonSerializerOptions.DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)
            .AddTeikemProblemResponses();
        services.AddAuthentication(PlatformHeaderAuthHandler.SchemeName).AddScheme<AuthenticationSchemeOptions, PlatformHeaderAuthHandler>(PlatformHeaderAuthHandler.SchemeName, _ => { });
        services.AddSingleton<IAuthorizationMiddlewareResultHandler, ProblemAuthorizationResultHandler>();
        services.AddSingleton<IAuthorizationPolicyProvider, PermissionPolicyProvider>();
        services.AddScoped<IAuthorizationHandler, PermissionHandler>();
        services.AddSingleton<IAuthorizationHandler, AccessTokenHandler>();
        services.AddAuthorization();

        var app = builder.Build();
        app.UseRouting();
        app.UseMiddleware<ExceptionHandlingMiddleware>();
        app.UseAuthentication();
        app.UseMiddleware<TenantContextMiddleware>();
        app.UseAuthorization();
        app.MapControllers();
        await app.StartAsync();
        var address = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First();
        return new ClientsApiServer(app, new HttpClient { BaseAddress = new Uri(address) });
    }

    public async Task<(HttpStatusCode Status, JsonElement Body)> SendAsync(HttpMethod method, string path, string? json, string acceptLanguage, int userId, int tenantId, bool platformAdmin = false)
    {
        using var request = new HttpRequestMessage(method, path);
        request.Headers.TryAddWithoutValidation("Accept-Language", acceptLanguage);
        request.Headers.TryAddWithoutValidation(PlatformHeaderAuthHandler.UserHeader, userId.ToString());
        request.Headers.TryAddWithoutValidation(PlatformHeaderAuthHandler.TenantHeader, tenantId.ToString());
        if (platformAdmin) request.Headers.TryAddWithoutValidation(PlatformHeaderAuthHandler.PlatformHeader, "1");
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

    private sealed class OnlyClientsController : ControllerFeatureProvider
    {
        protected override bool IsController(TypeInfo typeInfo) => typeInfo.AsType() == typeof(ClientsController);
    }
}

/// <summary>Autenticación de prueba: X-Test-User (sub), X-Test-Tenant (tid) y X-Test-Platform = 1 para el administrador de la plataforma. Sin X-Test-User, reto 401.</summary>
internal sealed class PlatformHeaderAuthHandler(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder)
    : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    public const string SchemeName = "TestPlatformHeaders";
    public const string UserHeader = "X-Test-User";
    public const string TenantHeader = "X-Test-Tenant";
    public const string PlatformHeader = "X-Test-Platform";

    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        if (!Request.Headers.TryGetValue(UserHeader, out var user)) return Task.FromResult(AuthenticateResult.NoResult());
        var claims = new List<Claim> { new(TeikemClaims.Subject, user.ToString()) };
        if (Request.Headers.TryGetValue(TenantHeader, out var tenant)) claims.Add(new Claim(TeikemClaims.TenantId, tenant.ToString()));
        if (Request.Headers.TryGetValue(PlatformHeader, out var platform) && platform == "1") claims.Add(new Claim(TeikemClaims.PlatformAdmin, "1"));
        var identity = new ClaimsIdentity(claims, SchemeName);
        return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), SchemeName)));
    }
}
