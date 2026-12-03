using System.Net;
using System.Reflection;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Mvc.ApplicationParts;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Teikem.Api.Auth;
using Teikem.Api.Controllers;
using Teikem.Api.Middleware;
using Teikem.Domain.Analytics;
using Teikem.Domain.Constants;
using Teikem.Domain.Notifications;
using Teikem.Infrastructure;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Analytics;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Localization;
using Teikem.Infrastructure.Notifications;
using Teikem.Infrastructure.Services;
using Xunit;
using NotificationChannels = Teikem.Domain.Notifications.NotificationChannels;

namespace Teikem.Tests;

/// <summary>
/// Mensajes bilingües F3 (G1) — informe programado y motivos de omisión del Registro de avisos en el idioma de quien los lee (§6.2-2, §6.2-4 y §6.4 del
/// plan). Puras: el correo del informe en español y en inglés, y la traducción al mostrar del resultado guardado. Con SQL Server REAL (los tres scripts de
/// producción; se omiten sin TEIKEM_TEST_SQLSERVER): un informe con destinatarios en inglés y en español sale en dos correos, cada uno en su idioma, con
/// un emisor de prueba en memoria (NUNCA Brevo); y GET /api/v1/notifications/log por HTTP (Kestrel local con el NotificationsController real) devuelve
/// los motivos en el idioma de la petición.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class ReportAndNoticeLanguageTests(RealOrdersFixture fx)
{
    private static readonly TimeZoneInfo Pr = TenantClock.Default.Zone;

    // ---------------------------------------------------------------- el correo del informe (puro)

    private static ReportRunResultDto Sample(int total = 5)
    {
        var cols = new[] { new ReportColumn("Name", "Nombre", DataFieldType.Text, false), new ReportColumn("Open", "Abierta", DataFieldType.Bool, false), new ReportColumn("Total", "Total", DataFieldType.Number, true) };
        var rows = new List<IDictionary<string, object?>> { new Dictionary<string, object?> { ["Name"] = "A", ["Open"] = true, ["Total"] = 1234.5m } };
        return new ReportRunResultDto(cols, rows, null, total);
    }

    [Fact]
    public void The_report_email_is_complete_in_spanish_and_in_english_with_the_same_amounts_and_dates()
    {
        var es = ReportEmailBuilder.Html("C", "R", DateRangeModes.Last30, Sample(), Pr, "es");
        Assert.Contains("Últimos 30 días", es);
        Assert.Contains(">Sí<", es);
        Assert.Contains("Se muestran 1 de 5 filas. Vea el resto en Teikem.", es);
        Assert.Contains("$1,234.50", es);

        var en = ReportEmailBuilder.Html("C", "R", DateRangeModes.Last30, Sample(), Pr, "en");
        Assert.Contains("Last 30 days", en);
        Assert.Contains(">Yes<", en);
        Assert.Contains("Showing 1 of 5 rows. See the rest in Teikem.", en);
        Assert.Contains("$1,234.50", en);   // el importe no cambia de formato
        foreach (var spanish in new[] { "Últimos", ">Sí<", "Se muestran", "Vea el resto" }) Assert.DoesNotContain(spanish, en);

        var empty = new ReportRunResultDto(Sample().Columns, new List<IDictionary<string, object?>>(), null, 0);
        Assert.Contains("No hay datos en el período.", ReportEmailBuilder.Html("C", "R", DateRangeModes.All, empty, Pr, "es"));
        Assert.Contains("There is no data for the period.", ReportEmailBuilder.Html("C", "R", DateRangeModes.All, empty, Pr, "en"));
        // sin idioma (o uno desconocido): español, como siempre
        Assert.Contains("Últimos 30 días", ReportEmailBuilder.Html("C", "R", DateRangeModes.Last30, Sample(), Pr));
        Assert.Contains(">Sí<", ReportEmailBuilder.Html("C", "R", DateRangeModes.Last30, Sample(), Pr, "fr"));

        var at = new ReportColumn("At", "At", DataFieldType.Date, false);
        var when = new DateTime(2026, 10, 17, 14, 30, 0, DateTimeKind.Utc);
        Assert.Equal(ReportEmailBuilder.FormatValue(when, at, Pr, "es"), ReportEmailBuilder.FormatValue(when, at, Pr, "en"));
        Assert.Equal("No", ReportEmailBuilder.FormatValue(false, at, Pr, "en"));
        Assert.Equal("Sí", ReportEmailBuilder.FormatValue(true, at, Pr, "es"));
    }

    [Theory]
    [InlineData(DateRangeModes.Last7, "Últimos 7 días", "Last 7 days")]
    [InlineData(DateRangeModes.Last30, "Últimos 30 días", "Last 30 days")]
    [InlineData(DateRangeModes.ThisMonth, "Este mes", "This month")]
    [InlineData(DateRangeModes.All, "Todo el historial", "All history")]
    public void Every_period_has_both_languages(string mode, string spanish, string english)
    {
        Assert.Equal(spanish, ReportEmailBuilder.RangeLabel(mode, "es"));
        Assert.Equal(english, ReportEmailBuilder.RangeLabel(mode, "en"));
    }

    // ---------------------------------------------------------------- el resultado guardado, al mostrarlo (puro, con el diccionario real)

    [Fact]
    public void The_stored_delivery_result_is_shown_in_the_language_of_the_request()
    {
        var loc = new MessageLocalizer();
        string? Show(string? m, string lang) => ReportDeliveryDisplay.Localize(m, lang, loc);

        Assert.Equal("Sent to 3 recipient(s) with 12 row(s).", Show(ReportDeliveryMessages.SentMessage(3, 12), "en"));
        Assert.Equal("Could not send to: a@b.co, c@d.co", Show(ReportDeliveryMessages.SendFailedMessage("a@b.co, c@d.co"), "en"));
        Assert.Equal("The report owner is no longer active.", Show(ReportDeliveryMessages.OwnerInactiveMessage, "en"));
        Assert.Equal("Email sending is not configured.", Show(ReportDeliveryMessages.EmailNotConfiguredMessage, "en"));
        Assert.Equal("Sent now: Sent to 1 recipient(s) with 0 row(s).", Show(ReportDeliveryMessages.ManualMessage(ReportDeliveryMessages.SentMessage(1, 0)), "en"));
        // compuesto por dentro: el envoltorio y el mensaje de la excepción de dominio que impidió correrlo
        Assert.Equal("Sent now: The report could not be run: Missing permission 'clients.read'.",
            Show(ReportDeliveryMessages.ManualMessage(ReportDeliveryMessages.RunFailedMessage("Falta el permiso 'clients.read'.")), "en"));
        // en español, lo guardado tal cual; lo que no tiene traducción (viejo o recortado), tal cual; null queda null
        Assert.Equal(ReportDeliveryMessages.SentMessage(3, 12), Show(ReportDeliveryMessages.SentMessage(3, 12), "es"));
        Assert.Equal("Texto viejo sin traducción", Show("Texto viejo sin traducción", "en"));
        Assert.Null(Show(null, "en"));
        Assert.Equal("Sent now: Texto viejo sin traducción", Show(ReportDeliveryMessages.ManualMessage("Texto viejo sin traducción"), "en"));
        // sin traductor (servicio armado a mano en una prueba): tal cual
        Assert.Equal(ReportDeliveryMessages.OwnerInactiveMessage, ReportDeliveryDisplay.Localize(ReportDeliveryMessages.OwnerInactiveMessage, "en", null));
    }

    [Fact]
    public void Every_reason_the_notice_log_can_show_has_an_english_version()
    {
        var loc = new MessageLocalizer();
        var reasons = new[]
        {
            "El destinatario no tiene correo.", "La bandeja solo llega a usuarios de la compañía.", "El usuario silenció este aviso.",
            NotificationRules.NotConfiguredMessage(NotificationChannels.Sms), NotificationRules.ContextUnreachableMessage("Vendedor de la orden", NotificationChannels.Email),
            NotificationRules.ContextUnreachableMessage("Cliente de la orden", NotificationChannels.Sms), NotificationRules.ContextUnreachableMessage("Encargado", NotificationChannels.App),
            ClientDocumentNoticeContent.NoSellersReason, ClientDocumentNoticeContent.CompanyOffReason, ClientDocumentNoticeContent.ClientOffReason,
            ClientDocumentNoticeContent.NoClientEmailReason, ClientDocumentNoticeContent.RemovedReason, ClientDocumentNoticeContent.RenewedReason,
            ClientDocumentNoticeContent.ValidToChangedReason, ClientDocumentNoticeContent.ClientInactiveReason,
            SalesChangeNoticeContent.NoAssigneeReason, SalesChangeNoticeContent.NoRegistrantReason, SalesChangeNoticeContent.AppliedOnRegisterReason,
            SalesOrderEmailContent.NoSellerReason, SalesOrderEmailContent.NoClientEmailReason, SalesOrderEmailContent.CancelledReason("OV-00012"), SalesOrderEmailContent.DraftReason("OV-00012"),
            SpecialPriceNoticeContent.NoChainSellersReason, SpecialPriceNoticeContent.InactiveReason, SpecialPriceNoticeContent.UnpublishedReason,
            SpecialPriceNoticeContent.RenewedReason, SpecialPriceNoticeContent.ValidToChangedReason, SpecialPriceNoticeContent.OwnerInactiveReason,
        };
        var untranslated = reasons.Where(r => loc.Localize(r, "en") == r).ToList();
        Assert.True(untranslated.Count == 0, "Motivos sin inglés: " + string.Join(" | ", untranslated));
        Assert.Equal("«Vendedor de la orden» has no email.", loc.Localize(NotificationRules.ContextUnreachableMessage("Vendedor de la orden", NotificationChannels.Email), "en"));
        Assert.Equal("Sales order OV-00012 was cancelled before the notice was sent.", loc.Localize(SalesOrderEmailContent.CancelledReason("OV-00012"), "en"));
    }

    // ---------------------------------------------------------------- con SQL Server real

    private sealed class CapturingEmail : ITransactionalEmailSender
    {
        public bool IsConfigured => true;
        public List<(string To, string Subject, string Html)> Sent { get; } = new();
        public Task SendAsync(string toEmail, string? toName, string subject, string htmlContent, CancellationToken ct, string? companyName = null)
        {
            Sent.Add((toEmail, subject, htmlContent));
            return Task.CompletedTask;
        }
    }

    private sealed class FixedClock(DateTime utcNow) : ITenantClock
    {
        public TimeZoneInfo Zone => Pr;
        public DateTime UtcNow => utcNow;
        public DateOnly Today => DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(utcNow, Pr));
        public DateTime StartOfDayUtc(DateOnly day) => TenantClock.Default.StartOfDayUtc(day);
        public DateOnly DayOf(DateTime utc) => DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(utc, DateTimeKind.Utc), Pr));
        public (DateTime? FromUtc, DateTime? ToUtcExclusive) UtcRange(DateOnly? from, DateOnly? to) => TenantClock.Default.UtcRange(from, to);
    }

    /// <summary>Un informe de clientes del dueño del mundo (columnas con etiqueta es/en y un sí/no), con programación diaria y esos destinatarios.</summary>
    private static async Task<int> NewClientReportAsync(RealWorld w, string emails)
    {
        await using var s = w.Scope();
        var dto = await s.Get<AnalyticsService>().CreateReportAsync(EntityTypes.Client,
            new ReportUpsertRequest("Clientes F3", null, null, null, new[] { "Code", "Name", "IsActive" }, null, null, null, null, "0 7 * * *", emails, null, DeliveryRangeMode: DateRangeModes.All), default);
        return dto.Id;
    }

    /// <summary>Una «petición» del dueño SIN ser administrador de plataforma, que solo lee clientes (el informe se corre con sus permisos).</summary>
    private static RealScope OwnerScope(RealWorld w, string lang)
    {
        var s = w.Scope(platformAdmin: false);
        s.Get<IMemoryCache>().Set($"perms:{w.UserId}:{w.TenantId}", new HashSet<string>(StringComparer.OrdinalIgnoreCase) { PermissionCatalog.DataSourceReadPermission(EntityTypes.Client)!, PermissionCatalog.AnalyticsManage });
        s.Tenant.Lang = lang;
        return s;
    }

    private static ReportDeliveryService Delivery(RealScope s, ITransactionalEmailSender email, ITenantClock clock)
        => new(s.Db, s.Tenant, clock, s.Get<AnalyticsService>(), email, s.Get<ILanguageResolver>(), s.Get<IMessageLocalizer>());

    private static Task SetLangAsync(RealWorld w, int userId, string lang) => w.ExecAsync($"UPDATE dbo.AspNetUsers SET PreferredLang = N'{lang}' WHERE Id = {userId}");

    [SqlServerFact]
    public async Task A_report_with_recipients_in_english_and_in_spanish_goes_out_as_two_emails_each_in_its_language()
    {
        var w = await fx.NewWorldAsync("Informe F3 dos idiomas", products: 1);
        await SetLangAsync(w, w.UserId, "es");   // el dueño
        var english = await w.AddUserAsync("ingles");
        var spanish = await w.AddUserAsync("espanol");
        await SetLangAsync(w, english, "en");
        await SetLangAsync(w, spanish, "es");
        var englishEmail = $"INGLES{w.TenantId}@pruebas.invalid";   // el correo se reconoce sin distinguir mayúsculas
        var spanishEmail = $"espanol{w.TenantId}@pruebas.invalid";
        const string loose = "suelto@otro.invalid";   // sin usuario: el idioma del dueño
        var reportId = await NewClientReportAsync(w, $"{englishEmail}, {spanishEmail}, {loose}");

        var email = new CapturingEmail();
        await using (var s = OwnerScope(w, "es"))
        {
            var (sent, skipped, failed) = await Delivery(s, email, new FixedClock(DateTime.UtcNow.AddDays(2))).RunDueAsync(default);
            Assert.Equal((1, 0, 0), (sent, skipped, failed));
            Assert.Equal(("es", w.UserId), (s.Tenant.Lang, s.Tenant.UserId));   // el contexto quedó como estaba
        }

        Assert.Equal(new[] { englishEmail, spanishEmail, loose }, email.Sent.Select(m => m.To).ToArray());
        var en = email.Sent[0].Html;
        Assert.Contains(">Name<", en);
        Assert.Contains(">Active<", en);
        Assert.Contains(">Yes<", en);
        Assert.Contains("All history", en);
        Assert.Contains("Farmacia Uno", en);
        foreach (var word in new[] { ">Nombre<", ">Activo<", ">Sí<", "Todo el historial" }) Assert.DoesNotContain(word, en);

        var es = email.Sent[1].Html;
        Assert.Equal(es, email.Sent[2].Html);   // el mismo correo para el grupo en español (se arma una vez)
        Assert.Contains(">Nombre<", es);
        Assert.Contains(">Activo<", es);
        Assert.Contains(">Sí<", es);
        Assert.Contains("Todo el historial", es);
        foreach (var word in new[] { ">Name<", ">Active<", ">Yes<", "All history" }) Assert.DoesNotContain(word, es);
        Assert.All(email.Sent, m => Assert.Equal(email.Sent[0].Subject, m.Subject));   // el asunto no lleva palabras

        // el resultado se guarda en español y se muestra en el idioma de quien lo ve
        Assert.Equal("Enviado a 3 destinatario(s) con 1 fila(s).", await w.ScalarAsync<string>($"SELECT LastDeliveryMessage FROM dbo.ReportDefinition WHERE ReportDefinitionId = {reportId}"));
        await using (var s = w.Scope())
        {
            s.Tenant.Lang = "en";
            Assert.Equal("Sent to 3 recipient(s) with 1 row(s).", (await s.Get<AnalyticsService>().GetReportAsync(reportId, default)).LastDeliveryMessage);
            s.Tenant.Lang = "es";
            Assert.Equal("Enviado a 3 destinatario(s) con 1 fila(s).", (await s.Get<AnalyticsService>().GetReportAsync(reportId, default)).LastDeliveryMessage);
        }
    }

    [SqlServerFact]
    public async Task A_loose_email_takes_the_owners_language_and_send_now_answers_in_the_language_of_the_request()
    {
        var w = await fx.NewWorldAsync("Informe F3 suelto", products: 1);
        await SetLangAsync(w, w.UserId, "en");   // el dueño lee en inglés
        var reportId = await NewClientReportAsync(w, "suelto@otro.invalid");

        var email = new CapturingEmail();
        ReportDeliveryResultDto result;
        await using (var s = OwnerScope(w, "es"))   // pulsa «Enviar ahora» con la pantalla en español
            result = await Delivery(s, email, new FixedClock(DateTime.UtcNow)).SendNowAsync(reportId, default);

        var mail = Assert.Single(email.Sent);
        Assert.Contains(">Name<", mail.Html);
        Assert.Contains(">Yes<", mail.Html);
        Assert.Equal("Enviado a 1 destinatario(s) con 1 fila(s).", result.Message);   // la respuesta la lee quien pulsó: su idioma
        Assert.Equal("Manual: Enviado a 1 destinatario(s) con 1 fila(s).", await w.ScalarAsync<string>($"SELECT LastDeliveryMessage FROM dbo.ReportDefinition WHERE ReportDefinitionId = {reportId}"));

        await using (var s = OwnerScope(w, "en"))
        {
            Assert.Equal("Sent to 1 recipient(s) with 1 row(s).", (await Delivery(s, email, new FixedClock(DateTime.UtcNow)).SendNowAsync(reportId, default)).Message);
            Assert.Equal("Sent now: Sent to 1 recipient(s) with 1 row(s).", (await s.Get<AnalyticsService>().GetReportAsync(reportId, default)).LastDeliveryMessage);
        }

        // el dueño pierde la lectura de clientes: no sale ningún correo y el motivo se traduce al mostrarlo (con el mensaje de adentro)
        email.Sent.Clear();
        await using (var s = OwnerScope(w, "en"))
        {
            s.Get<IMemoryCache>().Set($"perms:{w.UserId}:{w.TenantId}", new HashSet<string>(StringComparer.OrdinalIgnoreCase) { PermissionCatalog.AnalyticsManage });
            var failed = await Delivery(s, email, new FixedClock(DateTime.UtcNow)).SendNowAsync(reportId, default);
            Assert.Equal(ReportScheduleRules.StatusFailed, failed.Status);
            Assert.StartsWith("The report could not be run: ", failed.Message);
            Assert.DoesNotContain("No se pudo", failed.Message);
        }
        Assert.Empty(email.Sent);
        Assert.StartsWith("Manual: No se pudo correr el informe: ", await w.ScalarAsync<string>($"SELECT LastDeliveryMessage FROM dbo.ReportDefinition WHERE ReportDefinitionId = {reportId}"));
    }

    [SqlServerFact]
    public async Task The_notice_log_endpoint_shows_the_reasons_in_the_language_of_the_request_and_untranslated_text_as_it_is()
    {
        var w = await fx.NewWorldAsync("Registro F3", products: 1);
        var rows = new (string Recipient, string Channel, string Status, string Reason)[]
        {
            ("a@x.invalid", NotificationChannels.Email, NotificationLogStatuses.Skipped, "El destinatario no tiene correo."),
            ("(Vendedor de la orden)", NotificationChannels.Email, NotificationLogStatuses.Skipped, NotificationRules.ContextUnreachableMessage("Vendedor de la orden", NotificationChannels.Email)),
            ("(Vendedor)", NotificationChannels.App, NotificationLogStatuses.Skipped, SalesOrderEmailContent.NoSellerReason),
            ("b@x.invalid", NotificationChannels.Email, NotificationLogStatuses.Skipped, SalesOrderEmailContent.CancelledReason("OV-00012")),
            ("+17875550000", NotificationChannels.Sms, NotificationLogStatuses.Skipped, NotificationRules.NotConfiguredMessage(NotificationChannels.Sms)),
            ("c@x.invalid", NotificationChannels.Email, NotificationLogStatuses.Failed, "550 mailbox unavailable"),   // texto del proveedor: tal cual
            ("d@x.invalid", NotificationChannels.Email, NotificationLogStatuses.Skipped, "Motivo viejo que nadie tradujo."),   // lo viejo guardado: tal cual
        };
        await using (var s = w.Scope())
        {
            var rule = new NotificationRule { PublicId = Guid.NewGuid(), TenantId = w.TenantId, EventCode = NotificationCodes.TestEvent, Name = "Regla F3", IsActive = true, CreatedAtUtc = DateTime.UtcNow };
            s.Db.NotificationRules.Add(rule);
            var outbox = new NotificationOutbox { TenantId = w.TenantId, EventCode = NotificationCodes.TestEvent, Status = NotificationOutboxStatuses.Done, NextAttemptUtc = DateTime.UtcNow, CreatedAtUtc = DateTime.UtcNow };
            s.Db.NotificationOutbox.Add(outbox);
            await s.Db.SaveChangesAsync();
            foreach (var r in rows)
                s.Db.NotificationLogs.Add(new NotificationLog
                {
                    TenantId = w.TenantId, NotificationOutboxId = outbox.NotificationOutboxId, NotificationRuleId = rule.NotificationRuleId, EventCode = NotificationCodes.TestEvent,
                    Channel = r.Channel, Recipient = r.Recipient, Status = r.Status, Error = r.Reason, Attempts = 1, CreatedAtUtc = DateTime.UtcNow,
                });
            s.Db.NotificationLogs.Add(new NotificationLog
            {
                TenantId = w.TenantId, NotificationOutboxId = outbox.NotificationOutboxId, NotificationRuleId = rule.NotificationRuleId, EventCode = NotificationCodes.TestEvent,
                Channel = NotificationChannels.App, Recipient = "usuario 1", Status = NotificationLogStatuses.Sent, Error = null, Attempts = 1, CreatedAtUtc = DateTime.UtcNow, SentAtUtc = DateTime.UtcNow,
            });
            await s.Db.SaveChangesAsync();
        }

        await using var server = await NoticeLogApiServer.StartAsync(fx.ConnectionString!, w.UserId, w.TenantId);
        async Task<Dictionary<string, string?>> ReasonsAsync(string lang)
        {
            var (status, body) = await server.GetAsync("/api/v1/notifications/log?take=50", lang, w.UserId, w.TenantId);
            Assert.True(status == HttpStatusCode.OK, $"{(int)status}: {body}");
            return body.GetProperty("items").EnumerateArray().ToDictionary(i => i.GetProperty("recipient").GetString()!,
                i => i.TryGetProperty("error", out var e) && e.ValueKind == JsonValueKind.String ? e.GetString() : null);
        }

        var en = await ReasonsAsync("en");
        Assert.Equal("The recipient has no email.", en["a@x.invalid"]);
        Assert.Equal("«Vendedor de la orden» has no email.", en["(Vendedor de la orden)"]);   // la etiqueta va en el idioma de la compañía
        Assert.Equal("The order has no seller with an active user in the company.", en["(Vendedor)"]);
        Assert.Equal("Sales order OV-00012 was cancelled before the notice was sent.", en["b@x.invalid"]);
        Assert.Equal("The SMS channel is not configured in Teikem yet.", en["+17875550000"]);
        Assert.Equal("550 mailbox unavailable", en["c@x.invalid"]);
        Assert.Equal("Motivo viejo que nadie tradujo.", en["d@x.invalid"]);
        Assert.Null(en["usuario 1"]);

        var es = await ReasonsAsync("es");
        foreach (var r in rows) Assert.Equal(r.Reason, es[r.Recipient]);   // en español, lo guardado tal cual
        // y en la base sigue en español (lo guardado no se toca)
        Assert.Equal("El destinatario no tiene correo.", await w.ScalarAsync<string>($"SELECT Error FROM dbo.NotificationLog WHERE TenantId = {w.TenantId} AND Recipient = N'a@x.invalid'"));
    }
}

/// <summary>
/// Servidor Kestrel de prueba (127.0.0.1, puerto libre) con el DI REAL de la infraestructura sobre la base real y la tubería del API que toca el Registro de
/// avisos: ExceptionHandlingMiddleware, autenticación de prueba por cabeceras, TenantContextMiddleware (idioma de la petición), [RequirePermission] con
/// PermissionPolicyProvider/PermissionHandler y [RequireModule]. Solo expone el NotificationsController real. Sin trabajos de fondo y sin correo.
/// </summary>
internal sealed class NoticeLogApiServer : IAsyncDisposable
{
    private readonly WebApplication _app;
    private readonly HttpClient _client;

    private NoticeLogApiServer(WebApplication app, HttpClient client) { _app = app; _client = client; }

    public static async Task<NoticeLogApiServer> StartAsync(string connectionString, int userId, int tenantId)
    {
        var builder = WebApplication.CreateBuilder(new WebApplicationOptions { EnvironmentName = "Development", ApplicationName = typeof(NoticeLogApiServer).Assembly.GetName().Name });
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
                m.ApplicationParts.Add(new AssemblyPart(typeof(NotificationsController).Assembly));
                foreach (var p in m.FeatureProviders.OfType<ControllerFeatureProvider>().ToList()) m.FeatureProviders.Remove(p);
                m.FeatureProviders.Add(new OnlyNotificationsController());
            })
            .AddJsonOptions(o => o.JsonSerializerOptions.DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)
            .AddTeikemProblemResponses();
        services.AddAuthentication(HeaderAuthHandler.Scheme).AddScheme<AuthenticationSchemeOptions, HeaderAuthHandler>(HeaderAuthHandler.Scheme, _ => { });
        services.AddSingleton<IAuthorizationPolicyProvider, PermissionPolicyProvider>();
        services.AddScoped<IAuthorizationHandler, PermissionHandler>();
        services.AddSingleton<IAuthorizationHandler, AccessTokenHandler>();   // la política de permiso exige también el token de acceso
        services.AddSingleton<IAuthorizationMiddlewareResultHandler, ProblemAuthorizationResultHandler>();
        services.AddAuthorization();

        var app = builder.Build();
        // quien consulta: notifications.manage y el módulo SYSTEM encendido (sin depender de roles ni del seed de módulos de la compañía de prueba)
        var cache = app.Services.GetRequiredService<IMemoryCache>();
        cache.Set($"perms:{userId}:{tenantId}", new HashSet<string>(StringComparer.OrdinalIgnoreCase) { PermissionCatalog.NotificationsManage });
        cache.Set($"modules:{tenantId}", new HashSet<string>(StringComparer.OrdinalIgnoreCase) { ModuleKeys.System });
        app.UseRouting();
        app.UseMiddleware<ExceptionHandlingMiddleware>();
        app.UseAuthentication();
        app.UseMiddleware<TenantContextMiddleware>();
        app.UseAuthorization();
        app.MapControllers();
        await app.StartAsync();
        var address = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First();
        return new NoticeLogApiServer(app, new HttpClient { BaseAddress = new Uri(address) });
    }

    public async Task<(HttpStatusCode Status, JsonElement Body)> GetAsync(string path, string acceptLanguage, int userId, int tenantId)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, path);
        request.Headers.TryAddWithoutValidation("Accept-Language", acceptLanguage);
        request.Headers.TryAddWithoutValidation(HeaderAuthHandler.UserHeader, userId.ToString());
        request.Headers.TryAddWithoutValidation(HeaderAuthHandler.TenantHeader, tenantId.ToString());
        using var response = await _client.SendAsync(request);
        var raw = await response.Content.ReadAsStringAsync();
        return (response.StatusCode, string.IsNullOrEmpty(raw) ? default : JsonDocument.Parse(raw).RootElement.Clone());
    }

    public async ValueTask DisposeAsync()
    {
        _client.Dispose();
        await _app.DisposeAsync();
    }

    private sealed class OnlyNotificationsController : ControllerFeatureProvider
    {
        protected override bool IsController(TypeInfo typeInfo) => typeInfo.AsType() == typeof(NotificationsController);
    }
}
