using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Teikem.Domain.Platform;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.EmailUsage;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-17 — correos enviados: reglas puras del período, los umbrales (una sola vez, recalcular al cambiar el tope), la agrupación por compañía, el nombre
/// de la variable de entorno de Brevo, el texto del aviso, el tipo deducido de quién llama, el contador central con emisores FALSOS y el emisor de Brevo con
/// un HttpMessageHandler falso (nunca red, nunca llave real: las «llaves» son textos inventados en variables de PROCESO).
/// </summary>
public class EmailUsageTests
{
    // ---------- período ----------

    [Theory]
    [InlineData("DAY", "2026-12-17", "2026-12-17", "2026-12-18")]
    [InlineData("WEEK", "2026-12-17", "2026-12-14", "2026-12-21")]   // jueves → lunes 14; se reinicia el lunes 21
    [InlineData("WEEK", "2026-12-14", "2026-12-14", "2026-12-21")]   // lunes
    [InlineData("WEEK", "2026-12-20", "2026-12-14", "2026-12-21")]   // domingo: sigue en la semana del lunes 14
    [InlineData("MONTH", "2026-12-17", "2026-12-01", "2027-01-01")]
    [InlineData("MONTH", "2027-02-28", "2027-02-01", "2027-03-01")]
    public void The_period_starts_and_resets_on_the_utc_calendar(string period, string day, string start, string reset)
    {
        var s = EmailUsageRules.PeriodStart(period, DateOnly.Parse(day));
        Assert.Equal(DateOnly.Parse(start), s);
        Assert.Equal(DateOnly.Parse(reset), EmailUsageRules.PeriodEndExclusive(period, s));
    }

    // ---------- umbrales ----------

    [Theory]
    [InlineData(239, 300, false, false)]
    [InlineData(240, 300, true, false)]    // 80 % exacto
    [InlineData(299, 300, true, false)]
    [InlineData(300, 300, true, true)]     // 100 % exacto
    [InlineData(450, 300, true, true)]
    public void Thresholds_are_reached_with_integer_arithmetic(long consumed, int cap, bool warn, bool full)
    {
        Assert.Equal(warn, EmailUsageRules.Reached(consumed, cap, 80));
        Assert.Equal(full, EmailUsageRules.Reached(consumed, cap, 100));
    }

    [Fact]
    public void Each_threshold_fires_once_per_period()
    {
        Assert.Empty(EmailUsageRules.ToFire(100, 300, Array.Empty<int>()));
        Assert.Equal(new[] { 80 }, EmailUsageRules.ToFire(250, 300, Array.Empty<int>()));
        Assert.Empty(EmailUsageRules.ToFire(260, 300, new[] { 80 }));                  // ya avisado: no se repite
        Assert.Equal(new[] { 100 }, EmailUsageRules.ToFire(300, 300, new[] { 80 }));
        Assert.Empty(EmailUsageRules.ToFire(900, 300, new[] { 80, 100 }));
    }

    [Fact]
    public void Changing_the_cap_recalculates_without_repeating_or_losing()
    {
        // se avisó el 80 % con tope 300 (250 usados); se sube el tope a 1000: nada nuevo, y al volver a pasar el 80 % del tope nuevo no se repite
        Assert.Empty(EmailUsageRules.ToFire(250, 1000, new[] { 80 }));
        Assert.Empty(EmailUsageRules.ToFire(850, 1000, new[] { 80 }));
        Assert.Equal(new[] { 100 }, EmailUsageRules.ToFire(1000, 1000, new[] { 80 }));
        // se baja el tope por debajo de lo consumido: sale lo que falta (no se pierde)
        Assert.Equal(new[] { 80, 100 }, EmailUsageRules.ToFire(250, 200, Array.Empty<int>()));
    }

    [Fact]
    public void Crossing_both_at_once_sends_only_the_100_and_supersedes_the_80()
    {
        var (send, superseded) = EmailUsageRules.Pick(EmailUsageRules.ToFire(320, 300, Array.Empty<int>()));
        Assert.Equal(100, send);
        Assert.Equal(new[] { 80 }, superseded);
        Assert.Equal(((int?)null, 0), (EmailUsageRules.Pick(Array.Empty<int>()).Send, EmailUsageRules.Pick(Array.Empty<int>()).Superseded.Count));
    }

    [Fact]
    public void Percent_has_one_decimal_and_can_pass_100()
    {
        Assert.Equal(80m, EmailUsageRules.Percent(240, 300));
        Assert.Equal(33.3m, EmailUsageRules.Percent(1, 3));
        Assert.Equal(150m, EmailUsageRules.Percent(450, 300));
        Assert.Equal(0m, EmailUsageRules.Percent(10, 0));
    }

    [Fact]
    public void The_top_companies_are_grouped_by_name_and_skip_rows_without_company()
    {
        var top = EmailUsageRules.TopTenants(new (string?, long)[] { ("Depot", 50), ("Solutions", 120), (null, 999), ("depot", 30), ("Courier", 80), ("Otra", 10), ("Cero", 0) });
        Assert.Equal(new[] { "Solutions", "Courier", "Depot" }, top.Select(t => t.Name));   // empate de 80: por nombre
        Assert.Equal(new[] { 120L, 80L, 80L }, top.Select(t => t.Recipients));
    }

    // ---------- validación del límite ----------

    [Theory]
    [InlineData(null, "PLATFORM", false, null, "DAY", 300, "name", EmailUsageRules.NameRequiredMessage)]
    [InlineData("Brevo diario", "TODO", false, null, "DAY", 300, "scope", EmailUsageRules.ScopeInvalidMessage)]
    [InlineData("Brevo diario", "TENANT", false, null, "DAY", 300, "tenantPublicId", EmailUsageRules.TenantRequiredMessage)]
    [InlineData("Brevo diario", "PLATFORM", true, null, "DAY", 300, "tenantPublicId", EmailUsageRules.TenantNotAllowedMessage)]
    [InlineData("Brevo diario", "BREVO_ACCOUNT", false, null, "DAY", 300, "accountKey", BrevoAccountRules.AccountRequiredMessage)]
    [InlineData("Brevo diario", "BREVO_ACCOUNT", false, "PATH", "DAY", 300, "accountKey", BrevoAccountRules.VariableInvalidMessage)]
    [InlineData("Brevo diario", "PLATFORM", false, "Brevo__ApiKey", "DAY", 300, "accountKey", EmailUsageRules.AccountNotAllowedMessage)]
    [InlineData("Brevo diario", "PLATFORM", false, null, "YEAR", 300, "period", EmailUsageRules.PeriodInvalidMessage)]
    [InlineData("Brevo diario", "PLATFORM", false, null, "DAY", 0, "cap", EmailUsageRules.CapInvalidMessage)]
    [InlineData("Brevo diario", "PLATFORM", false, null, "DAY", 10_000_001, "cap", EmailUsageRules.CapTooBigMessage)]
    public void A_limit_is_validated_with_the_exact_message(string? name, string scope, bool hasTenant, string? account, string period, int cap, string field, string message)
        => Assert.Equal((field, message), EmailUsageRules.Validate(name, scope, hasTenant, account, period, cap));

    [Fact]
    public void A_valid_limit_passes_in_any_case()
    {
        Assert.Null(EmailUsageRules.Validate(" Brevo diario ", "platform", false, null, "day", 300));
        Assert.Null(EmailUsageRules.Validate("Depot", "TENANT", true, null, "MONTH", 9000));
        Assert.Null(EmailUsageRules.Validate("Cuenta 2", "BREVO_ACCOUNT", false, "Brevo__ApiKey_Compania2", "WEEK", 2000));
        Assert.Null(EmailUsageRules.Validate("Cuenta general", "BREVO_ACCOUNT", false, BrevoAccountRules.ConfigAccountKey, "DAY", 300));
        Assert.Equal(("name", EmailUsageRules.NameTooLongMessage), EmailUsageRules.Validate(new string('x', 101), "PLATFORM", false, null, "DAY", 1));
    }

    // ---------- nombre de la variable de Brevo ----------

    [Theory]
    [InlineData("Brevo__ApiKey", true)]
    [InlineData("Brevo__ApiKey_Compania2", true)]
    [InlineData("Brevo__X", true)]
    [InlineData("Brevo__", false)]
    [InlineData("ConnectionStrings__Default", false)]
    [InlineData("PATH", false)]
    [InlineData("Brevo__../x", false)]
    [InlineData("Brevo__Api Key", false)]
    [InlineData("Brevo__Api-Key", false)]
    [InlineData("brevo__ApiKey", false)]
    [InlineData("Brevo_ApiKey", false)]
    [InlineData("Brevo__ApiKey\n", false)]
    [InlineData("XBrevo__ApiKey", false)]
    [InlineData("Brevo:ApiKey", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void Only_brevo_variable_names_are_accepted(string? name, bool valid) => Assert.Equal(valid, BrevoAccountRules.IsValidVariable(name));

    [Fact]
    public void The_variable_name_has_at_most_60_characters_after_the_prefix()
    {
        Assert.True(BrevoAccountRules.IsValidVariable("Brevo__" + new string('A', 60)));
        Assert.False(BrevoAccountRules.IsValidVariable("Brevo__" + new string('A', 61)));
        Assert.Equal(BrevoAccountRules.MaxLength, ("Brevo__" + new string('A', 60)).Length);
    }

    [Fact]
    public void The_key_comes_from_the_named_variable_or_falls_back_to_the_configuration()
    {
        var env = new Dictionary<string, string?> { ["Brevo__ApiKey_Dos"] = "  llave-inventada-dos  ", ["Brevo__Vacia"] = " ", ["PATH"] = "c:/x" };
        string? Read(string n) => env.GetValueOrDefault(n);
        Assert.Equal(("llave-inventada-dos", "Brevo__ApiKey_Dos"), BrevoAccountRules.Resolve("Brevo__ApiKey_Dos", Read, "llave-config"));
        Assert.Equal(("llave-config", BrevoAccountRules.ConfigAccountKey), BrevoAccountRules.Resolve("Brevo__Vacia", Read, "llave-config"));   // vacía → configuración
        Assert.Equal(("llave-config", BrevoAccountRules.ConfigAccountKey), BrevoAccountRules.Resolve(null, Read, "llave-config"));
        Assert.Equal(("llave-config", BrevoAccountRules.ConfigAccountKey), BrevoAccountRules.Resolve("PATH", Read, "llave-config"));          // nombre no válido: nunca se lee
        Assert.Equal(((string?)null, BrevoAccountRules.ConfigAccountKey), BrevoAccountRules.Resolve(null, Read, null));
        Assert.Equal("Brevo__Propia", BrevoAccountRules.Effective(" Brevo__Propia ", "Brevo__Global"));
        Assert.Equal("Brevo__Global", BrevoAccountRules.Effective(null, "Brevo__Global"));
        Assert.Null(BrevoAccountRules.Effective(" ", null));
    }

    // ---------- texto del aviso ----------

    private static EmailUsageAlertFacts Facts(string scope, string? tenant = null, string? account = null, int threshold = 80, long consumed = 240)
        => new("Brevo diario", scope, tenant, account, EmailUsagePeriods.Day, new DateOnly(2026, 12, 17), new DateOnly(2026, 12, 18), threshold, consumed, 300,
            scope == EmailUsageScopes.Tenant ? Array.Empty<(string, long)>() : new[] { ("Advance Solutions", 150L), ("Advance Depot", 60L), ("Colavora", 30L) });

    [Fact]
    public void The_alert_says_which_limit_company_percent_usage_period_and_reset_in_spanish()
    {
        var (title, body) = EmailUsageAlertText.Build(Facts(EmailUsageScopes.Tenant, tenant: "Advance Depot"), "es");
        Assert.Equal("Correos: «Brevo diario» llegó al 80 % (Advance Depot)", title);
        Assert.Equal("El límite «Brevo diario» (Advance Depot) lleva 240 de 300 destinatarios (80 %) en el día, del 2026-12-17 al 2026-12-17. Se reinicia el 2026-12-18 (UTC).", body);

        var (t2, b2) = EmailUsageAlertText.Build(Facts(EmailUsageScopes.Platform, threshold: 100, consumed: 1300), "es");
        Assert.Equal("Correos: «Brevo diario» llegó al 100 % (toda la plataforma)", t2);
        Assert.Contains("lleva 1,300 de 300 destinatarios (433.3 %)", b2);
        Assert.Contains("Las compañías que más enviaron: Advance Solutions (150), Advance Depot (60), Colavora (30).", b2);
        Assert.EndsWith("Los correos pueden dejar de salir si el proveedor se queda sin cupo.", b2);
    }

    [Fact]
    public void The_alert_in_english_names_the_brevo_account_by_its_variable_never_the_key()
    {
        var (title, body) = EmailUsageAlertText.Build(Facts(EmailUsageScopes.BrevoAccount, account: "Brevo__ApiKey_Compania2"), "en");
        Assert.Equal("Emails: “Brevo diario” reached 80% (Brevo account Brevo__ApiKey_Compania2)", title);
        Assert.StartsWith("The limit “Brevo diario” (Brevo account Brevo__ApiKey_Compania2) is at 240 of 300 recipients (80%) this day, from 2026-12-17 to 2026-12-17. It resets on 2026-12-18 (UTC).", body);
        Assert.Contains("Companies that sent the most: Advance Solutions (150), Advance Depot (60), Colavora (30).", body);
        var html = EmailUsageAlertText.Html(body, "en", "https://test.example.test/");
        Assert.Contains("https://test.example.test/platform/email-usage", html);
        Assert.DoesNotContain("<script", EmailUsageAlertText.Html("<script>x</script>", "es", null));
    }

    // ---------- tipo del correo según quién llama ----------

    [Fact]
    public void The_kind_comes_from_the_first_known_caller()
    {
        Assert.Equal(EmailUsageKinds.Report, EmailUsageKindResolver.FromTypeNames(new[] { "CountingEmailSender", null, "ReportDeliveryService", "AuthService" }));
        Assert.Equal(EmailUsageKinds.Other, EmailUsageKindResolver.FromTypeNames(new[] { "Algo", "OtroServicio" }));
        // lo que queda debajo de la reanudación de un await es de otro envío: no cuenta
        Assert.Equal(EmailUsageKinds.Other, EmailUsageKindResolver.FromFrames(new (string?, string?)[]
            { ("Teikem.Tests", "Prueba"), ("System.Threading", "ExecutionContext"), ("Teikem.Infrastructure.EmailUsage", "EmailUsageAlertService") }));
        Assert.Equal(EmailUsageKinds.Report, EmailUsageKindResolver.FromFrames(new (string?, string?)[]
            { ("Teikem.Infrastructure.Services", "ReportDeliveryService"), ("System.Threading.Tasks", "Task"), ("x", "AuthService") }));
        Assert.Equal("Inner", EmailUsageKindResolver.OwnerName(typeof(Nested.Inner)));
        var stateMachine = typeof(TrustedBrowserService).GetNestedTypes(System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Public).First(t => t.Name.Contains('<'));
        Assert.Equal(nameof(TrustedBrowserService), EmailUsageKindResolver.OwnerName(stateMachine));
    }

    private static class Nested { public sealed class Inner { } }

    [Fact]
    public void Every_kind_of_the_map_is_a_known_kind()
        => Assert.All(EmailUsageKindResolver.ByCaller.Values, k => Assert.Contains(k, EmailUsageKinds.All));

    // ---------- el contador central con emisores falsos ----------

    private sealed class FakeSender(bool configured = true, bool local = false, Exception? fail = null) : ITransactionalEmailSender
    {
        public List<EmailMessage> Sent { get; } = new();
        public List<string?> Variables { get; } = new();
        public bool IsConfigured => configured;
        public bool IsLocalSink => local;
        public Task SendAsync(string toEmail, string? toName, string subject, string htmlContent, CancellationToken ct, string? companyName = null)
            => SendAsync(new EmailMessage(toEmail, toName, subject, htmlContent, companyName), ct);
        public Task SendAsync(EmailMessage message, CancellationToken ct)
        {
            Variables.Add(EmailSendContext.Current?.ApiKeyVariable);
            if (fail is not null) throw fail;
            Sent.Add(message);
            return Task.CompletedTask;
        }
    }

    private sealed class FakeRecorder(bool broken = false) : IEmailUsageRecorder
    {
        public List<EmailUsageEntry> Entries { get; } = new();
        public Task RecordAsync(EmailUsageEntry entry, CancellationToken ct)
        {
            if (broken) throw new InvalidOperationException("la base se cayó");
            Entries.Add(entry);
            return Task.CompletedTask;
        }
    }

    private sealed class FakeDirectory(string? variable = null, int? tenantByName = null) : IBrevoAccountDirectory
    {
        public List<int?> Asked { get; } = new();
        public string? CachedVariableFor(int? tenantId) => variable;
        public Task<string?> VariableForAsync(int? tenantId, CancellationToken ct) { Asked.Add(tenantId); return Task.FromResult(variable); }
        public Task<int?> TenantByNameAsync(string? companyName, CancellationToken ct) => Task.FromResult(companyName == "Advance Depot" ? tenantByName : null);
        public Task RefreshAsync(CancellationToken ct) => Task.CompletedTask;
    }

    private static CountingEmailSender Counter(ITransactionalEmailSender inner, IEmailUsageRecorder rec, IBrevoAccountDirectory? dir = null, int? session = null)
        => new(inner, rec, dir ?? new FakeDirectory(), () => session, NullLogger<CountingEmailSender>.Instance);

    [Fact]
    public async Task It_counts_each_recipient_of_a_group_email_and_passes_it_through_unchanged()
    {
        var inner = new FakeSender();
        var rec = new FakeRecorder();
        var msg = new EmailMessage("a@x.test", null, "Despacho", "<p>x</p>", "Advance Depot", null, new[] { "a@x.test", "b@x.test", "B@X.test", "c@x.test", " " });
        await Counter(inner, rec, session: 7).SendAsync(msg, CancellationToken.None);
        Assert.Same(msg, Assert.Single(inner.Sent));
        var e = Assert.Single(rec.Entries);
        Assert.Equal((7, 3, true, EmailUsageChannels.Provider, BrevoAccountRules.ConfigAccountKey), (e.SenderTenantId, e.Recipients, e.Succeeded, e.Channel, e.AccountKey));
    }

    [Fact]
    public async Task The_company_comes_from_the_context_then_the_session_then_the_sender_name()
    {
        var rec = new FakeRecorder();
        var dir = new FakeDirectory(tenantByName: 42);
        await Counter(new FakeSender(), rec, dir).SendAsync("u@x.test", "U", "Código", "<p>1</p>", CancellationToken.None, "Advance Depot");
        await Counter(new FakeSender(), rec, dir).SendAsync("u@x.test", "U", "Código", "<p>1</p>", CancellationToken.None, "Nadie");
        await Counter(new FakeSender(), rec, dir, session: 5).SendAsync("u@x.test", "U", "Código", "<p>1</p>", CancellationToken.None, "Advance Depot");
        using (EmailSendContext.Use(tenantId: 9))
            await Counter(new FakeSender(), rec, dir, session: 5).SendAsync("u@x.test", "U", "Código", "<p>1</p>", CancellationToken.None);
        Assert.Equal(new int?[] { 42, null, 5, 9 }, rec.Entries.Select(e => e.SenderTenantId));
        Assert.Equal(new int?[] { 42, null, 5, 9 }, dir.Asked);
    }

    [Fact]
    public async Task The_local_mailbox_and_the_no_key_case_are_recorded_apart()
    {
        var rec = new FakeRecorder();
        await Counter(new FakeSender(local: true), rec).SendAsync("a@x.test", null, "s", "<p/>", CancellationToken.None);
        await Counter(new FakeSender(configured: false), rec).SendAsync("a@x.test", null, "s", "<p/>", CancellationToken.None);
        Assert.Equal(new[] { (EmailUsageChannels.Local, BrevoAccountRules.LocalAccountKey), (EmailUsageChannels.None, BrevoAccountRules.ConfigAccountKey) },
            rec.Entries.Select(e => (e.Channel, e.AccountKey)));
    }

    [Fact]
    public async Task A_failed_send_is_recorded_as_failed_and_the_exception_still_reaches_the_caller()
    {
        var rec = new FakeRecorder();
        var boom = new InvalidOperationException("No se pudo enviar el correo.");
        var ex = await Assert.ThrowsAsync<InvalidOperationException>(() => Counter(new FakeSender(fail: boom), rec).SendAsync(new EmailMessage("a@x.test", null, "s", "<p/>"), CancellationToken.None));
        Assert.Same(boom, ex);
        var e = Assert.Single(rec.Entries);
        Assert.Equal((false, 1), (e.Succeeded, e.Recipients));
    }

    [Fact]
    public async Task A_broken_counter_never_breaks_the_send()
    {
        var inner = new FakeSender();
        await Counter(inner, new FakeRecorder(broken: true)).SendAsync(new EmailMessage("a@x.test", null, "s", "<p/>"), CancellationToken.None);
        Assert.Single(inner.Sent);
    }

    [Fact]
    public async Task The_explicit_kind_and_the_alert_flag_travel_with_the_send()
    {
        var rec = new FakeRecorder();
        await Counter(new FakeSender(), rec).SendAsync(new EmailMessage("a@x.test", null, "s", "<p/>"), CancellationToken.None);
        using (EmailSendContext.Use(kind: EmailUsageKinds.UsageAlert, suppressAlerts: true))
            await Counter(new FakeSender(), rec).SendAsync(new EmailMessage("a@x.test", null, "s", "<p/>"), CancellationToken.None);
        Assert.Equal((EmailUsageKinds.Other, false), (rec.Entries[0].Kind, rec.Entries[0].SuppressAlerts));   // esta prueba no está en la lista: OTHER
        Assert.Equal((EmailUsageKinds.UsageAlert, true), (rec.Entries[1].Kind, rec.Entries[1].SuppressAlerts));
        Assert.Null(EmailSendContext.Current);   // el contexto no se escapa
    }

    [Fact]
    public async Task The_kind_is_deduced_from_the_calling_service()
    {
        var rec = new FakeRecorder();
        await new TrustedBrowserService(Counter(new FakeSender(), rec)).SendAsync();
        Assert.Equal(EmailUsageKinds.TrustedBrowser, Assert.Single(rec.Entries).Kind);
    }

    /// <summary>Se llama igual que el servicio real: el contador lo reconoce por el nombre de la clase en la pila.</summary>
    private sealed class TrustedBrowserService(ITransactionalEmailSender email)
    {
        public async Task SendAsync()
        {
            await Task.Yield();
            await email.SendAsync(new EmailMessage("a@x.test", null, "Confirmar computadora", "<p/>"), CancellationToken.None);
        }
    }

    [Fact]
    public async Task The_variable_of_the_company_reaches_the_inner_sender_only_during_the_send()
    {
        var inner = new FakeSender();
        await Counter(inner, new FakeRecorder(), new FakeDirectory("Brevo__ApiKey_Compania2")).SendAsync(new EmailMessage("a@x.test", null, "s", "<p/>"), CancellationToken.None);
        Assert.Equal("Brevo__ApiKey_Compania2", Assert.Single(inner.Variables));
        Assert.Null(EmailSendContext.Current?.ApiKeyVariable);
    }

    // ---------- el emisor de Brevo con HTTP simulado ----------

    private sealed class StubHandler : HttpMessageHandler
    {
        public List<string?> Keys { get; } = new();
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Keys.Add(request.Headers.TryGetValues("api-key", out var v) ? v.Single() : null);
            return Task.FromResult(new HttpResponseMessage(System.Net.HttpStatusCode.Created) { Content = new StringContent("{\"messageId\":\"x\"}") });
        }
    }

    private static BrevoEmailSender Brevo(StubHandler handler, string? configKey)
        => new(new HttpClient(handler), new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Brevo:ApiKey"] = configKey, ["Brevo:FromEmail"] = "avisos@example.test",
        }).Build(), NullLogger<BrevoEmailSender>.Instance);

    [Fact]
    public async Task Brevo_reads_the_key_from_the_configured_process_variable_at_send_time()
    {
        var name = "Brevo__ApiKey_Prueba" + Guid.NewGuid().ToString("N")[..8];
        Environment.SetEnvironmentVariable(name, "llave-inventada-de-prueba");
        try
        {
            var handler = new StubHandler();
            var rec = new FakeRecorder();
            var sender = Counter(Brevo(handler, "llave-config-inventada"), rec, new FakeDirectory(name));
            Assert.True(sender.IsConfigured);
            await sender.SendAsync(new EmailMessage("a@example.test", null, "s", "<p/>"), CancellationToken.None);
            Assert.Equal("llave-inventada-de-prueba", Assert.Single(handler.Keys));
            Assert.Equal((EmailUsageChannels.Provider, name), (rec.Entries[0].Channel, rec.Entries[0].AccountKey));

            // la variable se vacía en el proceso: cae a Brevo:ApiKey de la configuración, como siempre
            Environment.SetEnvironmentVariable(name, null);
            await sender.SendAsync(new EmailMessage("a@example.test", null, "s", "<p/>"), CancellationToken.None);
            Assert.Equal("llave-config-inventada", handler.Keys[1]);
            Assert.Equal(BrevoAccountRules.ConfigAccountKey, rec.Entries[1].AccountKey);
        }
        finally
        {
            Environment.SetEnvironmentVariable(name, null);
        }
    }

    [Fact]
    public async Task Brevo_without_any_key_sends_nothing_and_counts_it_apart()
    {
        var handler = new StubHandler();
        var rec = new FakeRecorder();
        var sender = Counter(Brevo(handler, null), rec, new FakeDirectory("Brevo__NoExisteEnEstaPrueba_" + Guid.NewGuid().ToString("N")[..6]));
        Assert.False(sender.IsConfigured);
        await sender.SendAsync(new EmailMessage("a@example.test", null, "s", "<p/>"), CancellationToken.None);
        Assert.Empty(handler.Keys);
        Assert.Equal(EmailUsageChannels.None, Assert.Single(rec.Entries).Channel);
    }

    [Fact]
    public async Task Brevo_never_reads_a_variable_with_a_name_outside_the_rule()
    {
        Environment.SetEnvironmentVariable("TEIKEM_PRUEBA_AJENA", "no-debe-leerse");
        try
        {
            var handler = new StubHandler();
            var sender = Counter(Brevo(handler, "llave-config-inventada"), new FakeRecorder(), new FakeDirectory("TEIKEM_PRUEBA_AJENA"));
            await sender.SendAsync(new EmailMessage("a@example.test", null, "s", "<p/>"), CancellationToken.None);
            Assert.Equal("llave-config-inventada", Assert.Single(handler.Keys));
        }
        finally
        {
            Environment.SetEnvironmentVariable("TEIKEM_PRUEBA_AJENA", null);
        }
    }
}
