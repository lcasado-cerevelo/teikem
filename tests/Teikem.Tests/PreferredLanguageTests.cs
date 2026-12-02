using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Clients;
using Teikem.Domain.Common;
using Teikem.Domain.Fleet;
using Teikem.Domain.Identity;
using Teikem.Domain.Security;
using Teikem.Domain.Tenancy;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Localization;
using Teikem.Infrastructure.Persistence;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Mensajes bilingües F2 (docs/plan-mensajes-bilingues.md §6.4) — la regla «¿quién va a leer esto?» de <see cref="LanguageResolver"/>, rama por rama,
/// sobre una base en memoria: (1) lo lee quien pide → el idioma de la petición; (2) y (3) lo lee otra persona o nadie está conectado → el idioma
/// guardado del destinatario, el del cliente si el destinatario es un cliente, el de la compañía y, si no, español; (4) correos de autenticación →
/// el navegador si la persona lo pide para sí, el del destinatario si lo dispara otra (nunca el de quien lo dispara).
/// Nota (2026-12-02, decisión de Luis «nadie se queda sin idioma»): las columnas ya son NOT NULL DEFAULT 'es', así que «sin idioma» solo puede ser un
/// dato inconsistente; aquí se siembra como texto vacío (el null de antes) y la cadena de respaldo del resolver se sigue probando igual.
/// </summary>
public sealed class PreferredLanguageTests
{
    private const int TenantEn = 1, TenantEs = 2, TenantBad = 3;
    private const int UserEn = 10, UserNoPref = 11, UserNoPrefNoTenant = 12, UserEs = 13, UserNoPrefTenantEn = 14;
    private const int ClientEn = 20, ClientNoLangInEn = 21, ClientEs = 22;
    private const int DriverWithUserEn = 30, DriverWithUserNoPrefDriverEn = 31, DriverNoUserEn = 32, DriverNothingInTenantEn = 33;

    private static (LanguageResolver Resolver, TenantContext Tenant) Build(string requestLang = "es")
    {
        var tenant = new TenantContext { TenantFilterDisabled = true, Lang = requestLang, LangFromRequest = true };
        var options = new DbContextOptionsBuilder<TeikemDbContext>().UseInMemoryDatabase("lang-resolver-" + Guid.NewGuid()).Options;
        var db = new TeikemDbContext(options, tenant);
        db.Tenants.AddRange(
            new Tenant { TenantId = TenantEn, Name = "Company EN", DefaultLangCode = "en" },
            new Tenant { TenantId = TenantEs, Name = "Compañía ES", DefaultLangCode = "es" },
            new Tenant { TenantId = TenantBad, Name = "Compañía con código raro", DefaultLangCode = "fr" });
        db.Users.AddRange(
            User(UserEn, "en", TenantEs), User(UserNoPref, null, TenantEs), User(UserNoPrefNoTenant, null, null), User(UserEs, "es", TenantEn),
            User(UserNoPrefTenantEn, null, TenantEn));
        db.Clients.AddRange(
            Client(ClientEn, TenantEs, "en"), Client(ClientNoLangInEn, TenantEn, null), Client(ClientEs, TenantEn, "es"));
        db.Drivers.AddRange(
            Driver(DriverWithUserEn, TenantEs, UserEn, "es"), Driver(DriverWithUserNoPrefDriverEn, TenantEs, UserNoPref, "en"),
            Driver(DriverNoUserEn, TenantEs, null, "en"), Driver(DriverNothingInTenantEn, TenantEn, null, null));
        db.SaveChanges();
        db.ChangeTracker.Clear();
        return (new LanguageResolver(db, tenant), tenant);
    }

    private static ApplicationUser User(int id, string? lang, int? defaultTenant)
        => new() { Id = id, UserName = $"u{id}", Email = $"u{id}@pruebas.invalid", PreferredLang = lang ?? string.Empty, DefaultTenantId = defaultTenant, IsActive = true };

    private static Client Client(int id, int tenantId, string? noticeLang)
        => new() { ClientId = id, PublicId = Guid.NewGuid(), TenantId = tenantId, Code = $"C{id}", Name = $"Cliente {id}", StatusCodeId = 1, IsActive = true, NoticeLang = noticeLang ?? string.Empty };

    private static Driver Driver(int id, int tenantId, int? userId, string? lang)
        => new() { DriverId = id, TenantId = tenantId, EmployeeCode = $"D{id}", FullName = $"Chofer {id}", UserId = userId, PreferredLang = lang ?? string.Empty, StatusCodeId = 1, IsActive = true };

    // ---------------------------------------------------------------- reglas puras

    [Theory]
    [InlineData("es", "es")]
    [InlineData("en", "en")]
    [InlineData(" EN ", "en")]
    [InlineData("Es", "es")]
    [InlineData("en-US", null)]
    [InlineData("fr", null)]
    [InlineData("", null)]
    [InlineData(null, null)]
    public void Normalize_accepts_only_es_and_en(string? given, string? expected)
        => Assert.Equal(expected, PreferredLanguageRules.Normalize(given));

    [Fact]
    public void Pick_takes_the_first_valid_candidate_and_falls_back_to_spanish()
    {
        Assert.Equal("en", PreferredLanguageRules.Pick(null, "fr", "EN", "es"));
        Assert.Equal("es", PreferredLanguageRules.Pick(null, "", "de"));
        Assert.Equal("es", PreferredLanguageRules.Pick());
    }

    // ---------------------------------------------------------------- 1. lo lee quien hace la petición

    [Theory]
    [InlineData("en", "en")]
    [InlineData("es", "es")]
    [InlineData("xx", "es")]
    public void ForRequest_is_the_language_of_the_request(string requestLang, string expected)
        => Assert.Equal(expected, Build(requestLang).Resolver.ForRequest());

    // ---------------------------------------------------------------- 2 y 3. lo lee otra persona / nadie conectado

    [Fact]
    public async Task ForUser_uses_the_recipients_own_language_over_client_company_and_request()
    {
        var (r, _) = Build(requestLang: "es");
        Assert.Equal("en", await r.ForUserAsync(UserEn));
        Assert.Equal("en", await r.ForUserAsync(UserEn, TenantEs, ClientEs));   // su elección gana a la del cliente y a la de la compañía
        Assert.Equal("es", await Build(requestLang: "en").Resolver.ForUserAsync(UserEs));   // y nunca la pisa el idioma de quien dispara
    }

    [Fact]
    public async Task ForUser_without_a_choice_falls_to_the_client_then_the_company_then_spanish()
    {
        var (r, _) = Build(requestLang: "en");   // quien dispara está en inglés: no cuenta
        Assert.Equal("en", await r.ForUserAsync(UserNoPref, clientId: ClientEn));          // usuario del portal: el idioma del cliente
        Assert.Equal("en", await r.ForUserAsync(UserNoPref, clientId: ClientNoLangInEn));  // cliente sin idioma: el de la compañía del cliente
        Assert.Equal("es", await r.ForUserAsync(UserNoPref, tenantId: TenantEs));          // sin cliente: la compañía indicada
        Assert.Equal("en", await r.ForUserAsync(UserNoPref, tenantId: TenantEn));
        Assert.Equal("es", await r.ForUserAsync(UserNoPref));                              // sin compañía indicada: la predeterminada del usuario (es)
        Assert.Equal("en", await r.ForUserAsync(UserNoPrefTenantEn));                      // (en)
        Assert.Equal("es", await r.ForUserAsync(UserNoPrefNoTenant));                      // sin nada: español
        Assert.Equal("es", await r.ForUserAsync(UserNoPref, tenantId: TenantBad));         // compañía con un código que no es es/en: español
        Assert.Equal("en", await r.ForUserAsync(9999, tenantId: TenantEn));                // usuario que no existe: lo mismo sin su preferencia
    }

    [Fact]
    public async Task ForClient_uses_the_clients_language_even_if_whoever_triggers_it_uses_another()
    {
        var (r, _) = Build(requestLang: "es");
        Assert.Equal("en", await r.ForClientAsync(ClientEn));            // compañía en español, cliente en inglés → inglés
        Assert.Equal("es", await Build(requestLang: "en").Resolver.ForClientAsync(ClientEs));   // compañía en inglés, cliente en español, quien dispara en inglés → español
        Assert.Equal("en", await r.ForClientAsync(ClientNoLangInEn));    // cliente sin idioma → el de su compañía
        Assert.Equal("es", await r.ForClientAsync(9999));                // cliente que no existe → español
    }

    [Fact]
    public async Task ForDriver_uses_the_drivers_user_then_the_driver_row_then_the_company()
    {
        var (r, _) = Build(requestLang: "es");
        Assert.Equal("en", await r.ForDriverAsync(DriverWithUserEn));               // el usuario del chofer (en) gana a la ficha (es)
        Assert.Equal("en", await r.ForDriverAsync(DriverWithUserNoPrefDriverEn));   // usuario sin elegir → la ficha del chofer
        Assert.Equal("en", await r.ForDriverAsync(DriverNoUserEn));                 // chofer sin usuario → la ficha
        Assert.Equal("en", await r.ForDriverAsync(DriverNothingInTenantEn));        // nada guardado → la compañía
        Assert.Equal("es", await r.ForDriverAsync(9999));                           // chofer que no existe → español
    }

    [Fact]
    public async Task ForTenant_uses_the_company_language_or_spanish()
    {
        var (r, _) = Build(requestLang: "en");
        Assert.Equal("en", await r.ForTenantAsync(TenantEn));
        Assert.Equal("es", await r.ForTenantAsync(TenantEs));
        Assert.Equal("es", await r.ForTenantAsync(TenantBad));
        Assert.Equal("es", await r.ForTenantAsync(null));     // un job sin compañía: español, no el idioma de ninguna petición
        Assert.Equal("es", await r.ForTenantAsync(9999));
    }

    // ---------------------------------------------------------------- 4. correos de autenticación

    [Fact]
    public async Task AuthEmail_requested_by_the_person_uses_the_browser_language()
    {
        var (r, _) = Build(requestLang: "en");
        Assert.Equal("en", await r.ForAuthEmailAsync(AuthEmailRequester.Self, UserEs));   // pide su contraseña con la pantalla en inglés aunque guardó español
        Assert.Equal("es", await Build(requestLang: "es").Resolver.ForAuthEmailAsync(AuthEmailRequester.Self, UserEn));
        Assert.Equal("en", await r.ForAuthEmailAsync(AuthEmailRequester.Self, null));      // aún sin usuario identificado: el navegador
    }

    [Fact]
    public async Task AuthEmail_triggered_by_someone_else_uses_the_recipient_and_never_the_trigger()
    {
        var (r, _) = Build(requestLang: "en");   // el administrador que dispara tiene la pantalla en inglés
        Assert.Equal("es", await r.ForAuthEmailAsync(AuthEmailRequester.Other, UserEs, TenantEn));                       // el destinatario eligió español
        Assert.Equal("es", await r.ForAuthEmailAsync(AuthEmailRequester.Other, UserNoPref, TenantEs));                   // sin elegir: la compañía (es), no el inglés del administrador
        Assert.Equal("es", await r.ForAuthEmailAsync(AuthEmailRequester.Other, UserNoPref, TenantEn, ClientEs));         // invitación al portal: el idioma del cliente
        Assert.Equal("es", await r.ForAuthEmailAsync(AuthEmailRequester.Other, null, clientId: ClientEs));               // sin usuario todavía: el cliente
        Assert.Equal("es", await r.ForAuthEmailAsync(AuthEmailRequester.Other, null, tenantId: TenantEs));               // ni usuario ni cliente: la compañía
        Assert.Equal("es", await r.ForAuthEmailAsync(AuthEmailRequester.Other, null));                                   // nada: español

        var (r2, _) = Build(requestLang: "es");  // y al revés: administrador en español, destinatario en inglés
        Assert.Equal("en", await r2.ForAuthEmailAsync(AuthEmailRequester.Other, UserEn, TenantEs));
        Assert.Equal("en", await r2.ForAuthEmailAsync(AuthEmailRequester.Other, UserNoPrefTenantEn));
        Assert.Equal("en", await r2.ForAuthEmailAsync(AuthEmailRequester.Other, null, clientId: ClientNoLangInEn));
    }

    // ---------------------------------------------------------------- rutas abiertas

    [Fact]
    public void The_language_route_is_open_to_portal_sessions_and_to_the_legal_gate_but_the_rest_of_me_is_not()
    {
        Assert.True(PortalScopeRules.IsAllowedForPortal("/api/v1/me/language"));
        Assert.True(PortalScopeRules.IsAllowedForPortal("/API/V1/Me/Language/"));
        Assert.True(PortalScopeRules.IsAllowedForConsignee("/api/v1/me/language"));
        Assert.False(PortalScopeRules.IsAllowedForPortal("/api/v1/me"));
        Assert.False(PortalScopeRules.IsAllowedForPortal("/api/v1/me/preferences/sales.entryMode"));
        Assert.False(PortalScopeRules.IsAllowedForPortal("/api/v1/me/language/otra"));
        Assert.True(LegalRules.IsExemptPath("/api/v1/me/language"));
        Assert.False(LegalRules.IsExemptPath("/api/v1/me/pin"));
    }
}
