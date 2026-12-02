using System.Text.RegularExpressions;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Teikem.Domain.Catalogs;
using Teikem.Domain.Constants;
using Teikem.Domain.Identity;
using Teikem.Domain.Security;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Localization;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Mensajes bilingües F2 (docs/plan-mensajes-bilingues.md §6.2-1 y §6.4 regla 4) — los 6 correos de autenticación salen enteros en español o en inglés,
/// con el mismo contenido, enlaces y vigencias, y en el idioma correcto: el de la petición cuando la persona los pide para sí misma (código de
/// verificación, cuenta bloqueada, restablecer contraseña, confirmar computadora) y el del destinatario cuando los dispara otra persona (MFA reiniciado,
/// invitación al portal: su preferencia, si no la del cliente o la compañía; nunca la de quien los dispara). Nada se envía: emisor en memoria.
/// </summary>
public class AuthEmailsBilingualTests
{
    private const string Password = "Clave-Segura-2026x";
    private const string BrowserToken = "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
    private const string ChromeOnWindows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

    // ---------------------------------------------------------------- ningún idioma mezclado

    /// <summary>El texto que se lee (sin etiquetas ni direcciones web: los enlaces llevan «reset-password», «accept-invite»…).</summary>
    private static string Visible(string text)
        => System.Net.WebUtility.HtmlDecode(Regex.Replace(Regex.Replace(text, "<[^>]+>", " "), @"https?://\S+", " "));

    private static readonly Regex SpanishMarkers = new(
        @"[áéíóúñ¿¡]|\b(hola|su|sus|usted|correo|contraseña|enlace|cuenta|minutos?|horas|días|computadora|navegador|dirección|fecha|desconocida|pulse|elegir|invitaron|vence|vale|compañía|verifique|bloqueó|si|fue)\b",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    private static readonly Regex EnglishMarkers = new(
        @"\b(hello|your|you|the|email|password|link|account|minutes?|hours|days|computer|browser|address|date|unknown|press|choose|invited|expires|valid|company|sign|verify|locked|if|was)\b",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    private static void AssertEnglishOnly((string Subject, string Html) mail)
    {
        foreach (var part in new[] { mail.Subject, Visible(mail.Html) })
        {
            var spanish = SpanishMarkers.Matches(part).Select(m => m.Value).ToList();
            Assert.True(spanish.Count == 0, $"Texto en español dentro del correo en inglés: {string.Join(", ", spanish)} — «{part}»");
        }
        Assert.Matches(EnglishMarkers, Visible(mail.Html));
    }

    private static void AssertSpanishOnly((string Subject, string Html) mail)
    {
        foreach (var part in new[] { mail.Subject, Visible(mail.Html) })
        {
            var english = EnglishMarkers.Matches(part).Select(m => m.Value).ToList();
            Assert.True(english.Count == 0, $"Texto en inglés dentro del correo en español: {string.Join(", ", english)} — «{part}»");
        }
        Assert.Matches(SpanishMarkers, Visible(mail.Html));
    }

    private static void AssertBothContain(string expected, (string Subject, string Html) es, (string Subject, string Html) en)
    {
        Assert.Contains(expected, es.Html);
        Assert.Contains(expected, en.Html);
    }

    // ---------------------------------------------------------------- contenido (funciones puras)

    [Fact]
    public void Verification_code_is_complete_in_each_language_with_the_same_code()
    {
        var es = AuthEmails.VerificationCode(false, "Ana Torres", "123456");
        var en = AuthEmails.VerificationCode(true, "Ana Torres", "123456");
        Assert.Equal("Su código de verificación de Teikem", es.Subject);
        Assert.Equal("Your Teikem verification code", en.Subject);
        AssertSpanishOnly(es);
        AssertEnglishOnly(en);
        AssertBothContain("123456", es, en);
        AssertBothContain("Ana Torres", es, en);
        // sin nombre, el saludo no deja un espacio colgando
        Assert.Contains("<p>Hello,</p>", AuthEmails.VerificationCode(true, null, "1").Html);
        Assert.Contains("<p>Hola:</p>", AuthEmails.VerificationCode(false, " ", "1").Html);
    }

    [Fact]
    public void Mfa_reset_is_complete_in_each_language_and_names_the_company()
    {
        var es = AuthEmails.MfaReset(false, "Advance <Logistics>");
        var en = AuthEmails.MfaReset(true, "Advance <Logistics>");
        Assert.Equal("Su verificación en dos pasos de Teikem fue reiniciada", es.Subject);
        Assert.Equal("Your Teikem two-step verification was reset", en.Subject);
        AssertSpanishOnly(es);
        AssertEnglishOnly(en);
        AssertBothContain("Advance &lt;Logistics&gt;", es, en);
        Assert.Contains("your company", AuthEmails.MfaReset(true, null).Html);
        Assert.Contains("su compañía", AuthEmails.MfaReset(false, null).Html);
    }

    [Theory]
    [InlineData(1, "1 minuto", "1 minute")]
    [InlineData(15, "15 minutos", "15 minutes")]
    public void Lockout_is_complete_in_each_language_with_the_same_wait_and_address(int minutes, string esWait, string enWait)
    {
        var es = AuthEmails.Lockout(false, "Ana Torres", minutes, "10.1.2.3");
        var en = AuthEmails.Lockout(true, "Ana Torres", minutes, "10.1.2.3");
        Assert.Equal("Su cuenta se bloqueó temporalmente", es.Subject);
        Assert.Equal("Your account was temporarily locked", en.Subject);
        AssertSpanishOnly(es);
        AssertEnglishOnly(en);
        Assert.Contains($"<b>{esWait}</b>", es.Html);
        Assert.Contains($"<b>{enWait}</b>", en.Html);
        AssertBothContain("10.1.2.3", es, en);
        Assert.DoesNotContain("10.1.2.3", AuthEmails.Lockout(true, "Ana", minutes, null).Html);
    }

    [Fact]
    public void Password_reset_is_complete_in_each_language_with_the_same_link_and_validity()
    {
        const string link = "https://app.test/reset-password?email=ana%40t.local&token=abc";
        var es = AuthEmails.PasswordReset(false, "Ana Torres", link, 30);
        var en = AuthEmails.PasswordReset(true, "Ana Torres", link, 30);
        Assert.Equal("Restablecer su contraseña de Teikem", es.Subject);
        Assert.Equal("Reset your Teikem password", en.Subject);
        AssertSpanishOnly(es);
        AssertEnglishOnly(en);
        AssertBothContain("href=\"https://app.test/reset-password?email=ana%40t.local&amp;token=abc\"", es, en);
        Assert.Contains("vale 30 minutos", es.Html);
        Assert.Contains("valid for 30 minutes", en.Html);
    }

    [Fact]
    public void Browser_confirmation_is_complete_in_each_language_with_the_same_link_and_validity()
    {
        const string link = "https://app.test/confirm-browser?token=abc";
        var at = new DateTime(2026, 12, 2, 15, 4, 0, DateTimeKind.Utc);
        var es = AuthEmails.ConfirmBrowser(false, "Ana Torres", ChromeOnWindows, null, at, link, 24, 30);
        var en = AuthEmails.ConfirmBrowser(true, "Ana Torres", ChromeOnWindows, null, at, link, 24, 30);
        Assert.Equal("Confirme esta computadora para entrar", es.Subject);
        Assert.Equal("Confirm this computer to sign in", en.Subject);
        AssertSpanishOnly(es);
        AssertEnglishOnly(en);
        Assert.Contains("Chrome en Windows", es.Html);
        Assert.Contains("Chrome on Windows", en.Html);
        Assert.Contains("desconocida", es.Html);
        Assert.Contains("unknown", en.Html);
        AssertBothContain($"href=\"{link}\"", es, en);
        AssertBothContain("2026-12-02 15:04 UTC", es, en);
        Assert.Contains("vale 24 horas", es.Html);
        Assert.Contains("valid for 24 hours", en.Html);
        Assert.Contains("30 días", es.Html);
        Assert.Contains("30 days", en.Html);
        // un navegador que no se reconoce tampoco mezcla idiomas
        Assert.Equal("Browser", AuthEmails.BrowserLabel(null, english: true));
        Assert.Equal("Browser on Linux", AuthEmails.BrowserLabel("Mozilla/5.0 (X11; Linux x86_64)", english: true));
        Assert.Equal("Navegador en Linux", AuthEmails.BrowserLabel("Mozilla/5.0 (X11; Linux x86_64)", english: false));
    }

    [Fact]
    public void Portal_invitation_is_complete_in_each_language_with_the_same_link_and_expiry()
    {
        const string link = "https://portal.test/accept-invite?email=a&token=b";
        var expires = new DateTime(2026, 12, 4, 12, 0, 0, DateTimeKind.Utc);
        var es = InvitationEmail.Build(false, link, "AxisCare", "Advance Logistics", expires);
        var en = InvitationEmail.Build(true, link, "AxisCare", "Advance Logistics", expires);
        Assert.Equal(InvitationEmail.Subject, es.Subject);
        Assert.Equal(InvitationEmail.SubjectEn, en.Subject);
        AssertSpanishOnly(es);
        AssertEnglishOnly(en);
        AssertBothContain("href=\"https://portal.test/accept-invite?email=a&amp;token=b\"", es, en);
        AssertBothContain("2026-12-04 12:00 UTC", es, en);
        AssertBothContain("<b>AxisCare</b>", es, en);
        AssertBothContain("Advance Logistics", es, en);
        Assert.Equal(es.Html, InvitationEmail.Html(link, "AxisCare", "Advance Logistics", expires));   // el español sigue siendo el de siempre
    }

    // ---------------------------------------------------------------- regla de idioma (§6.4 regla 4) con los servicios reales

    private static async Task<WmsFixture> FixtureAsync()
    {
        var f = await WmsFixture.CreateAsync(s =>
        {
            s.AddIdentityCore<ApplicationUser>().AddRoles<ApplicationRole>().AddEntityFrameworkStores<TeikemDbContext>().AddDefaultTokenProviders();
            s.Configure<IdentityOptions>(o => { o.Lockout.MaxFailedAccessAttempts = 5; o.Lockout.DefaultLockoutTimeSpan = TimeSpan.FromMinutes(15); });
            s.AddSingleton<ISecurityEventWriter>(_ => new ReceivingNullSecurityEventWriter());
            s.AddSingleton(new JwtTokenService(Options.Create(new JwtOptions { SigningKey = new string('k', 64) })));
            s.AddSingleton<IDataProtectionProvider>(new EphemeralDataProtectionProvider());
            s.AddSingleton<IPasswordBreachChecker, NoOpPasswordBreachChecker>();
            s.AddSingleton<DeviceService>();
            s.AddSingleton<PinService>();
            s.AddSingleton<IOptions<OnboardingOptions>>(Options.Create(new OnboardingOptions { Enabled = false }));
            s.AddSingleton<IOptions<PasswordResetOptions>>(Options.Create(new PasswordResetOptions { WebBaseUrl = "https://app.test", LinkMinutes = 30 }));
            s.AddSingleton<IOptions<TrustedBrowserOptions>>(Options.Create(new TrustedBrowserOptions { Enabled = true }));
            s.AddSingleton<NoEmailSender>();
            s.AddSingleton<ITransactionalEmailSender>(sp => sp.GetRequiredService<NoEmailSender>());
            s.AddSingleton<ILanguageResolver>(sp => new LanguageResolver(sp.GetRequiredService<TeikemDbContext>(), sp.GetRequiredService<ITenantContext>()));
            s.AddSingleton<TrustedBrowserService>();
            s.AddSingleton<AuthService>();
        });
        f.Db.StatusCodes.Add(new StatusCode { StatusCodeId = 900, Entity = StatusDomains.MembershipStatus, InternalCode = MembershipStatuses.Active, LabelJson = "{\"es\":\"Activo\"}", IsActive = true });
        f.Db.LookupCodes.Add(new LookupCode { LookupCodeId = 950, Entity = LookupDomains.MfaFactorType, InternalCode = MfaFactorTypes.Totp, LabelJson = "{\"es\":\"TOTP\"}", IsActive = true });
        // 1 = el administrador del contexto; 2 = Ana, la destinataria de los correos (su primer ingreso: el correo todavía sin verificar).
        foreach (var (id, mail) in new[] { (1, "admin@t.local"), (2, "ana@t.local") })
        {
            var u = new ApplicationUser
            {
                Id = id, UserName = mail, NormalizedUserName = mail.ToUpperInvariant(), Email = mail, NormalizedEmail = mail.ToUpperInvariant(), FullName = "Ana Torres",
                SecurityStamp = "s" + id, IsActive = true, LockoutEnabled = true, OnboardingRequired = false, MustChangePassword = false, EmailVerifiedUtc = id == 1 ? DateTime.UtcNow : null,
            };
            u.PasswordHash = new PasswordHasher<ApplicationUser>().HashPassword(u, Password);
            f.Db.Users.Add(u);
        }
        await f.Db.SaveChangesAsync();
        foreach (var tn in await f.Db.Tenants.IgnoreQueryFilters().ToListAsync()) { tn.MfaRequired = false; tn.DefaultLangCode = "es"; }
        foreach (var id in new[] { 1, 2 }) f.Db.UserTenants.Add(new UserTenant { UserId = id, TenantId = WmsFixture.TenantId, StatusCodeId = 900, IsDefault = true });
        await f.Db.SaveChangesAsync();
        f.Lookups.Load(f.Db.LookupCodes.IgnoreQueryFilters().AsNoTracking().ToList());
        f.Db.ChangeTracker.Clear();
        return f;
    }

    /// <summary>La pantalla de quien hace la petición (lo que manda Accept-Language).</summary>
    private static void RequestIn(WmsFixture f, string lang) { f.Tenant.Lang = lang; f.Tenant.LangFromRequest = true; }

    private static async Task SetAsync(WmsFixture f, int userId, string? preferredLang = null, string? tenantLang = null)
    {
        var u = await f.Db.Users.IgnoreQueryFilters().SingleAsync(x => x.Id == userId);
        // Nota (2026-12-02, Luis: «nadie se queda sin idioma»): la columna ya es NOT NULL; «sin preferencia» (null en los casos) se siembra como un dato
        // inconsistente (vacío) para seguir probando la cadena de respaldo del resolver.
        u.PreferredLang = preferredLang ?? string.Empty;
        if (tenantLang is not null) (await f.Db.Tenants.IgnoreQueryFilters().SingleAsync(t => t.TenantId == WmsFixture.TenantId)).DefaultLangCode = tenantLang;
        await f.Db.SaveChangesAsync();
        f.Db.ChangeTracker.Clear();
    }

    private static (string Subject, string Html) Last(WmsFixture f)
    {
        var m = f.Get<NoEmailSender>().Sent.Last();
        return (m.Subject, m.Html);
    }

    [Theory]
    [InlineData("en", "es")]   // la pantalla en inglés manda aunque su preferencia guardada sea español
    [InlineData("es", "en")]
    public async Task Verification_code_goes_in_the_language_of_the_request(string requestLang, string storedLang)
    {
        await using var f = await FixtureAsync();
        await SetAsync(f, 2, preferredLang: storedLang);
        RequestIn(f, requestLang);

        await f.Get<AuthService>().SendOnboardingEmailCodeAsync(2, WmsFixture.TenantId, default);

        var mail = Last(f);
        if (requestLang == "en") { Assert.Equal("Your Teikem verification code", mail.Subject); AssertEnglishOnly(mail); }
        else { Assert.Equal("Su código de verificación de Teikem", mail.Subject); AssertSpanishOnly(mail); }
    }

    [Theory]
    [InlineData("en", "es")]
    [InlineData("es", "en")]
    public async Task Password_reset_goes_in_the_language_of_the_request(string requestLang, string storedLang)
    {
        await using var f = await FixtureAsync();
        await SetAsync(f, 2, preferredLang: storedLang);
        RequestIn(f, requestLang);

        var result = await f.Get<AuthService>().RequestPasswordResetAsync(new ForgotPasswordRequest("ana@t.local"), default);

        var mail = Last(f);
        Assert.Contains("https://app.test/reset-password?email=ana%40t.local", mail.Html);   // mismo enlace en los dos idiomas
        if (requestLang == "en") { Assert.Equal("Reset your Teikem password", mail.Subject); AssertEnglishOnly(mail); Assert.Contains("30 minutes", mail.Html); }
        else { Assert.Equal("Restablecer su contraseña de Teikem", mail.Subject); AssertSpanishOnly(mail); Assert.Contains("30 minutos", mail.Html); }
        Assert.Equal(AuthService.ForgotPasswordMessage, result.Message);
    }

    [Theory]
    [InlineData("en", "es")]
    [InlineData("es", "en")]
    public async Task Lockout_goes_in_the_language_of_the_request_that_locked_the_account(string requestLang, string storedLang)
    {
        await using var f = await FixtureAsync();
        await SetAsync(f, 2, preferredLang: storedLang);
        RequestIn(f, requestLang);
        f.Tenant.IpAddress = "10.1.2.3";
        var auth = f.Get<AuthService>();

        for (var i = 0; i < 5; i++)
            await Assert.ThrowsAsync<UnauthorizedException>(() => auth.LoginAsync(new LoginRequest("ana@t.local", "equivocada", null, null), default));

        var mail = Assert.Single(f.Get<NoEmailSender>().Sent);
        Assert.Contains("10.1.2.3", mail.Html);
        if (requestLang == "en") { Assert.Equal("Your account was temporarily locked", mail.Subject); AssertEnglishOnly((mail.Subject, mail.Html)); }
        else { Assert.Equal("Su cuenta se bloqueó temporalmente", mail.Subject); AssertSpanishOnly((mail.Subject, mail.Html)); }
    }

    [Theory]
    [InlineData("en", "es")]
    [InlineData("es", "en")]
    public async Task Browser_confirmation_goes_in_the_language_of_the_request(string requestLang, string storedLang)
    {
        await using var f = await FixtureAsync();
        await SetAsync(f, 1, preferredLang: storedLang);
        RequestIn(f, requestLang);
        f.Tenant.UserAgent = ChromeOnWindows;
        f.Tenant.IpAddress = "10.1.2.3";
        var user = await f.Db.Users.AsNoTracking().SingleAsync(u => u.Id == 1);

        var check = await f.Get<TrustedBrowserService>().CheckAsync(user, BrowserToken, null, default);

        Assert.True(check.Sent);
        var mail = Last(f);
        Assert.Contains("https://app.test/confirm-browser?token=", mail.Html);
        Assert.Contains("10.1.2.3", mail.Html);
        if (requestLang == "en") { Assert.Equal("Confirm this computer to sign in", mail.Subject); AssertEnglishOnly(mail); Assert.Contains("Chrome on Windows", mail.Html); }
        else { Assert.Equal("Confirme esta computadora para entrar", mail.Subject); AssertSpanishOnly(mail); Assert.Contains("Chrome en Windows", mail.Html); }
        // la etiqueta que se guarda (y se ve en «Mis computadoras») no cambia
        Assert.Equal("Chrome en Windows", (await f.Db.TrustedBrowsers.AsNoTracking().SingleAsync()).Label);
    }

    [Theory]
    // (pantalla del administrador, preferencia de Ana, idioma de la compañía) → idioma del correo
    [InlineData("en", null, "es", "es")]   // el administrador en inglés no cuenta: Ana no eligió y la compañía es español
    [InlineData("es", "en", "es", "en")]   // Ana eligió inglés: manda aunque el administrador y la compañía estén en español
    [InlineData("en", "es", "en", "es")]   // Ana eligió español: manda sobre la compañía y el administrador en inglés
    [InlineData("es", null, "en", "en")]   // sin preferencia: el de la compañía
    public async Task Mfa_reset_goes_in_the_language_of_the_recipient_never_of_the_admin(string adminLang, string? anaLang, string tenantLang, string expected)
    {
        await using var f = await FixtureAsync();
        await SetAsync(f, 2, preferredLang: anaLang, tenantLang: tenantLang);
        RequestIn(f, adminLang);

        await f.Get<AuthService>().AdminResetMfaAsync(2, default);

        var mail = Last(f);
        Assert.Equal("ana@t.local", f.Get<NoEmailSender>().Sent.Last().To);
        if (expected == "en") { Assert.Equal("Your Teikem two-step verification was reset", mail.Subject); AssertEnglishOnly(mail); }
        else { Assert.Equal("Su verificación en dos pasos de Teikem fue reiniciada", mail.Subject); AssertSpanishOnly(mail); }
    }

    private static IConfiguration PortalConfig()
        => new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["Portal:WebBaseUrl"] = "https://portal.test" }).Build();

    [Theory]
    // (pantalla de quien invita, preferencia del invitado, idioma del cliente, idioma de la compañía) → idioma del correo
    [InlineData("en", null, "es", "en", "es")]    // quien invita está en inglés y la compañía también, pero el cliente pidió español
    [InlineData("es", null, "en", "es", "en")]    // el cliente en inglés aunque quien invita y la compañía estén en español
    [InlineData("es", "en", "es", "es", "en")]    // la cuenta invitada ya eligió inglés: manda sobre el cliente
    [InlineData("en", null, null, "es", "es")]    // ni invitado ni cliente: la compañía, nunca la pantalla de quien invita
    [InlineData("es", null, null, "en", "en")]
    public async Task Portal_invitation_goes_in_the_language_of_the_invitee_then_the_client_then_the_company(
        string inviterLang, string? inviteeLang, string? clientLang, string tenantLang, string expected)
    {
        await using var f = await FixtureAsync();
        await SetAsync(f, 2, preferredLang: inviteeLang, tenantLang: tenantLang);
        var client = await f.AddClientAsync("AXC");   // AddClientAsync deja la entidad suelta: se cambia la fila guardada
        var row = await f.Db.Clients.IgnoreQueryFilters().SingleAsync(c => c.ClientId == client.ClientId);
        row.Name = "AxisCare";
        row.NoticeLang = clientLang ?? string.Empty;   // «cliente sin idioma» = dato inconsistente (la columna es NOT NULL desde 2026-12-02)
        await f.Db.SaveChangesAsync();
        f.Db.ChangeTracker.Clear();
        RequestIn(f, inviterLang);
        var sender = new EmailInvitationSender(f.Get<NoEmailSender>(), PortalConfig(), f.Tenant, f.Db, NullLogger<EmailInvitationSender>.Instance, f.Get<ILanguageResolver>());
        IInvitationSender inviter = sender;
        var expires = DateTime.UtcNow.AddHours(48);

        await inviter.SendInviteAsync("ana@t.local", "tok/en", "AxisCare", expires, 2, client.ClientId, default);

        var mail = Last(f);
        Assert.Contains("https://portal.test/accept-invite?email=ana%40t.local&amp;token=tok%2Fen", mail.Html);   // mismo enlace en los dos idiomas
        Assert.Contains(expires.ToString("yyyy-MM-dd HH:mm") + " UTC", mail.Html);                                  // misma vigencia
        if (expected == "en") { Assert.Equal(InvitationEmail.SubjectEn, mail.Subject); AssertEnglishOnly(mail); }
        else { Assert.Equal(InvitationEmail.Subject, mail.Subject); AssertSpanishOnly(mail); }
    }
}
