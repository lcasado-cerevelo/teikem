using System.Text;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Teikem.Api.Controllers;
using Teikem.Api.Middleware;
using Teikem.Domain.Audit;
using Teikem.Domain.Catalogs;
using Teikem.Domain.Constants;
using Teikem.Domain.Identity;
using Teikem.Domain.Integrations;
using Teikem.Domain.Jobs;
using Teikem.Domain.Security;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Jobs;
using Teikem.Infrastructure.Localization;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Mensajes bilingües F3, pieza G2 (docs/plan-mensajes-bilingues.md §6.2-4, 5 y 6; §6.4 «¿quién va a leer esto?»; §6.5 lo guardado no se migra):
/// la ayuda de CSV por idioma; el CSV de «Actividad» y el de la bandeja de integraciones con encabezados, etiquetas y nombre de archivo en el idioma
/// de la petición (Accept-Language → TenantContextMiddleware.ResolveLang → TenantContext.Lang → controlador); la salida de una integración con la
/// etiqueta del estatus en el idioma de la compañía (nunca «es» fijo ni el de quien mira); y los resultados guardados de trabajos e integraciones,
/// traducidos al mostrarlos cuando el diccionario tiene su plantilla (si no, tal cual).
/// </summary>
public class CsvAndJobResultLanguageTests
{
    // ------------------------------------------------------------------ ayuda de CSV

    private static readonly CsvColumn[] Columns = [new("Cuándo", "When"), new("Motivo, detalle", "Reason, detail")];

    [Theory]
    [InlineData("es", "Cuándo,\"Motivo, detalle\"")]
    [InlineData("en", "When,\"Reason, detail\"")]
    [InlineData("EN", "When,\"Reason, detail\"")]
    [InlineData("fr", "Cuándo,\"Motivo, detalle\"")]
    [InlineData(null, "Cuándo,\"Motivo, detalle\"")]
    public void Header_line_is_in_the_request_language_and_escaped(string? lang, string expected)
        => Assert.Equal(expected, LocalizedCsv.HeaderLine(lang, Columns));

    [Fact]
    public void File_name_follows_the_language_and_keeps_the_stamp()
    {
        var stamp = new DateTime(2026, 12, 2, 9, 5, 0, DateTimeKind.Utc);
        Assert.Equal("actividad-20261202-0905.csv", LocalizedCsv.FileName("es", "actividad", "activity", stamp));
        Assert.Equal("activity-20261202-0905.csv", LocalizedCsv.FileName("en", "actividad", "activity", stamp));
        Assert.Equal("integrations-inbox.csv", LocalizedCsv.FileName("en", "bandeja-integraciones", "integrations-inbox"));
        Assert.Equal("bandeja-integraciones.txt", LocalizedCsv.FileName("es", "bandeja-integraciones", "integrations-inbox", extension: "txt"));
    }

    [Fact]
    public void Escape_quotes_only_when_needed_and_bom_is_prepended()
    {
        Assert.Equal("", LocalizedCsv.Escape(null));
        Assert.Equal("simple", LocalizedCsv.Escape("simple"));
        Assert.Equal("\"a,b\"", LocalizedCsv.Escape("a,b"));
        Assert.Equal("\"di \"\"hola\"\"\"", LocalizedCsv.Escape("di \"hola\""));
        Assert.Equal("\"l1\nl2\"", LocalizedCsv.Escape("l1\nl2"));
        Assert.Equal("a;b", LocalizedCsv.Escape("a;b"));
        Assert.Equal("\"a;b\"", LocalizedCsv.Escape("a;b", ';'));
        var bytes = LocalizedCsv.Utf8WithBom("x");
        Assert.Equal(new byte[] { 0xEF, 0xBB, 0xBF, (byte)'x' }, bytes);
    }

    // ------------------------------------------------------------------ endpoints de CSV

    /// <summary>El idioma como lo deja el middleware a partir del encabezado Accept-Language de la petición.</summary>
    private static string LangFromAcceptLanguage(string acceptLanguage)
    {
        var http = new DefaultHttpContext();
        http.Request.Headers.AcceptLanguage = acceptLanguage;
        return TenantContextMiddleware.ResolveLang(http);
    }

    private static string Text(FileContentResult file)
    {
        var bytes = file.FileContents;
        Assert.True(bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF, "El CSV debe llevar BOM.");
        return Encoding.UTF8.GetString(bytes, 3, bytes.Length - 3);
    }

    private static async Task<WmsFixture> AuditFixtureAsync()
    {
        var f = await WmsFixture.CreateAsync(s => s.AddSingleton<AuditQueryService>());
        LookupCode L(int id, string entity, string code, string es, string en) => new() { LookupCodeId = id, Entity = entity, InternalCode = code, LabelJson = $"{{\"es\":\"{es}\",\"en\":\"{en}\"}}", IsActive = true };
        f.Db.LookupCodes.AddRange(
            L(9201, LookupDomains.SecurityEventType, SecurityEventTypes.Login, "Inicio de sesión", "Sign-in"),
            L(9202, LookupDomains.SecurityOutcome, SecurityOutcomes.Success, "Éxito", "Success"),
            L(9203, LookupDomains.AuditAction, AuditActions.Update, "Modificación", "Update"),
            L(9204, LookupDomains.EntityType, "TENANT", "Compañía", "Company"));
        f.Db.Users.Add(new ApplicationUser { Id = 1, UserName = "yo@t.local", Email = "yo@t.local", FullName = "Yo Mismo", IsActive = true });
        var t0 = new DateTime(2026, 11, 30, 12, 0, 0, DateTimeKind.Utc);
        f.Db.AuditLogs.Add(new AuditLog { TenantId = WmsFixture.TenantId, EntityTypeLookupId = 9204, EntityId = 7, ActionLookupId = 9203, UserId = 1, ChangesJson = "{\"SessionDays\":{\"from\":1,\"to\":2}}", CreatedAtUtc = t0 });
        f.Db.SecurityEvents.Add(new SecurityEvent { TenantId = WmsFixture.TenantId, UserId = 1, EventTypeLookupId = 9201, OutcomeLookupId = 9202, IpAddress = "10.0.0.1", CreatedAtUtc = t0.AddMinutes(1) });
        await f.Db.SaveChangesAsync();
        f.Lookups.Load(f.Db.LookupCodes.IgnoreQueryFilters().AsNoTracking().ToList());
        f.Db.ChangeTracker.Clear();
        return f;
    }

    [Fact]
    public async Task Activity_csv_comes_in_english_with_accept_language_en()
    {
        await using var f = await AuditFixtureAsync();
        f.Tenant.Lang = LangFromAcceptLanguage("en-US,en;q=0.9,es;q=0.5");
        var controller = new AuditController(f.Get<AuditQueryService>(), null!);

        var file = Assert.IsType<FileContentResult>(await controller.Export(ct: default));

        Assert.Matches(@"^activity-\d{8}-\d{4}\.csv$", file.FileDownloadName);
        var lines = Text(file).Split(Environment.NewLine, StringSplitOptions.RemoveEmptyEntries);
        Assert.Equal("When,Type,User,Detail,IP,Correlation", lines[0]);
        Assert.Contains(lines, l => l.Contains("Security · Sign-in · Success") && l.Contains("10.0.0.1"));
        Assert.Contains(lines, l => l.Contains("Change · Update · Company"));
        Assert.DoesNotContain(lines, l => l.Contains("Seguridad") || l.Contains("Cambio") || l.Contains("Éxito"));
    }

    [Fact]
    public async Task Activity_csv_stays_in_spanish_with_accept_language_es()
    {
        await using var f = await AuditFixtureAsync();
        f.Tenant.Lang = LangFromAcceptLanguage("es-MX,es;q=0.9");
        var controller = new AuditController(f.Get<AuditQueryService>(), null!);

        var file = Assert.IsType<FileContentResult>(await controller.Export(ct: default));

        Assert.Matches(@"^actividad-\d{8}-\d{4}\.csv$", file.FileDownloadName);
        var lines = Text(file).Split(Environment.NewLine, StringSplitOptions.RemoveEmptyEntries);
        Assert.Equal("Cuando,Tipo,Usuario,Detalle,IP,Correlacion", lines[0]);   // el encabezado de siempre (smoke.sh lo busca)
        Assert.Contains(lines, l => l.Contains("Seguridad · Inicio de sesión · Éxito"));
        Assert.Contains(lines, l => l.Contains("Cambio · Modificación · Compañía"));
    }

    private static async Task<(WmsFixture F, IntegrationsController Controller)> InboxFixtureAsync(string acceptLanguage)
    {
        var f = await WmsFixture.CreateAsync();
        var integration = new Integration { TenantId = WmsFixture.TenantId, PublicId = Guid.NewGuid(), Name = "Pedidos ACME" };
        f.Db.Integrations.Add(integration);
        await f.Db.SaveChangesAsync();
        f.Db.IntegrationInboxItems.AddRange(
            new IntegrationInboxItem { TenantId = WmsFixture.TenantId, IntegrationId = integration.IntegrationId, IntegrationRunId = 1, SourceRow = 4, ReferenceKey = "PO-1", Reason = "El envío no se pudo procesar.", CreatedAtUtc = new DateTime(2026, 12, 1, 8, 30, 0, DateTimeKind.Utc) },
            new IntegrationInboxItem { TenantId = WmsFixture.TenantId, IntegrationId = integration.IntegrationId, IntegrationRunId = 1, SourceRow = 5, ReferenceKey = "PO-2", Reason = "Un motivo sin plantilla que se queda tal cual.", CreatedAtUtc = new DateTime(2026, 12, 1, 8, 31, 0, DateTimeKind.Utc) });
        await f.Db.SaveChangesAsync();
        f.Db.ChangeTracker.Clear();
        f.Tenant.Lang = LangFromAcceptLanguage(acceptLanguage);
        var inbox = new IntegrationInboxService(f.Db, f.Tenant, null!, new MessageLocalizer());
        var controller = new IntegrationsController(null!, null!, inbox, null!, null!, null!, null!, null!, f.Tenant);
        return (f, controller);
    }

    [Fact]
    public async Task Inbox_csv_comes_in_english_with_accept_language_en()
    {
        var (f, controller) = await InboxFixtureAsync("en");
        await using var _ = f;

        var file = Assert.IsType<FileContentResult>(await controller.InboxExport(null, default));

        Assert.Equal("integrations-inbox.csv", file.FileDownloadName);
        var lines = Text(file).Split(Environment.NewLine, StringSplitOptions.RemoveEmptyEntries);
        Assert.Equal("integration,file,row,reference,reason,date", lines[0]);
        Assert.Contains(lines, l => l.Contains("\"PO-1\"") && l.Contains("\"The shipment could not be processed.\""));
        Assert.Contains(lines, l => l.Contains("\"PO-2\"") && l.Contains("\"Un motivo sin plantilla que se queda tal cual.\""));   // sin plantilla: tal cual
    }

    [Fact]
    public async Task Inbox_csv_stays_in_spanish_with_accept_language_es()
    {
        var (f, controller) = await InboxFixtureAsync("es");
        await using var _ = f;

        var file = Assert.IsType<FileContentResult>(await controller.InboxExport(null, default));

        Assert.Equal("bandeja-integraciones.csv", file.FileDownloadName);
        var lines = Text(file).Split(Environment.NewLine, StringSplitOptions.RemoveEmptyEntries);
        Assert.Equal("integracion,archivo,fila,referencia,motivo,fecha", lines[0]);
        Assert.Contains(lines, l => l.Contains("\"El envío no se pudo procesar.\""));
    }

    // ------------------------------------------------------------------ salida de integraciones (§6.2-6)

    private static async Task<(WmsFixture F, Integration Integration, int OrderId)> OutputFixtureAsync(string companyLang)
    {
        var f = await WmsFixture.CreateAsync(s =>
        {
            s.AddSingleton<ILanguageResolver>(sp => new LanguageResolver(sp.GetRequiredService<Teikem.Infrastructure.Persistence.TeikemDbContext>(), sp.GetRequiredService<ITenantContext>()));
            s.AddSingleton<OutputBuilder>();
        });
        var tenant = await f.Db.Tenants.FirstAsync(t => t.TenantId == WmsFixture.TenantId);
        tenant.DefaultLangCode = companyLang;
        var delivered = await f.Db.StatusCodes.FirstAsync(s => s.Entity == StatusDomains.OrderStatus && s.InternalCode == OrderStatuses.Delivered);
        delivered.LabelJson = "{\"es\":\"Entregada\",\"en\":\"Delivered\"}";
        await f.Db.SaveChangesAsync();
        var client = await f.AddClientAsync("CL-OUT");
        var order = await f.AddOrderAsync(client.ClientId, "ORD-OUT-1", OrderStatuses.Delivered);
        var integration = new Integration { TenantId = WmsFixture.TenantId, PublicId = Guid.NewGuid(), Name = "Salida", Direction = IntegrationDirections.Outbound, ClientId = client.ClientId };
        f.Db.ChangeTracker.Clear();
        return (f, integration, order.TransportOrderId);
    }

    [Fact]
    public async Task Output_status_label_is_in_english_for_an_english_company_even_if_the_viewer_uses_spanish()
    {
        var (f, integration, orderId) = await OutputFixtureAsync("en");
        await using var _ = f;
        f.Tenant.Lang = "es";   // quien mira la vista previa no decide: lo lee otro sistema

        var rows = await f.Get<OutputBuilder>().BuildAsync(integration, [orderId], default);

        Assert.Equal("Delivered", rows.Single()["statusLabel"]);
        Assert.Equal(OrderStatuses.Delivered, rows.Single()["status"]);   // el código no cambia
        Assert.Equal("en", await f.Get<OutputBuilder>().LangOfAsync(integration, default));
    }

    [Fact]
    public async Task Output_status_label_is_in_spanish_for_a_spanish_company_even_if_the_viewer_uses_english()
    {
        var (f, integration, orderId) = await OutputFixtureAsync("es");
        await using var _ = f;
        f.Tenant.Lang = "en";

        var rows = await f.Get<OutputBuilder>().BuildAsync(integration, [orderId], default);

        Assert.Equal("Entregada", rows.Single()["statusLabel"]);
    }

    // ------------------------------------------------------------------ resultados guardados de trabajos e integraciones

    public static IEnumerable<object[]> StoredResults() => new[]
    {
        new object[] { "3 enviados, 1 sin teléfono, 0 por reintentar.", "3 sent, 1 without a phone, 0 to retry." },
        new object[] { "2 enviado(s), 0 omitido(s), 1 con error.", "2 sent, 0 skipped, 1 with errors." },
        new object[] { "Nada que limpiar.", "Nothing to clean up." },
        new object[] { "El módulo de integraciones está apagado.", "The integrations module is turned off." },
        new object[] { "Foto del 2026-12-01: 14 cifras guardadas.", "Snapshot of 2026-12-01: 14 figures saved." },
        new object[] { "4 aviso(s) nuevo(s): 3 por vencer y 1 vencido(s); 2 ya se habían avisado.", "4 new notice(s): 3 expiring and 1 expired; 2 had already been notified." },
        new object[] { "4 aviso(s) nuevo(s): 3 por vencer y 1 vencido(s); 2 ya se habían avisado. 5 quedaron para la siguiente corrida (tope de 200).", "4 new notice(s): 3 expiring and 1 expired; 2 had already been notified. 5 were left for the next run (limit of 200)." },
        new object[] { "2 archivo(s): 10 envío(s) creado(s), 1 a la bandeja.", "2 file(s): 10 shipment(s) created, 1 to the inbox." },
        new object[] { "2 archivo(s): 10 envío(s) creado(s), 1 a la bandeja, 1 archivo(s) con error.", "2 file(s): 10 shipment(s) created, 1 to the inbox, 1 file(s) with errors." },
        new object[] { "1 archivo(s): 3 envío(s) creado(s), 0 a la bandeja. Lectura dudosa en 1 archivo(s): f.pdf (71 %). Verifique lo creado.", "1 file(s): 3 shipment(s) created, 0 to the inbox. Doubtful reading in 1 file(s): f.pdf (71 %). Check what was created." },
        new object[] { "1 envío(s) armado(s) con 5 envío(s): 1 enviado(s), 0 por reintentar, 0 no entregado(s).", "1 output(s) built with 5 shipment(s): 1 sent, 0 to retry, 0 undelivered." },
        new object[] { "El servidor respondió 503.", "The server responded 503." },
        new object[] { "Tiempo de espera agotado (10 s).", "Timed out (10 s)." },
        new object[] { "El trabajo superó su tiempo máximo o se interrumpió.", "The job exceeded its maximum run time or was interrupted." },
        new object[] { "Sin archivos nuevos.", "No new files." },
    };

    [Theory]
    [MemberData(nameof(StoredResults))]
    public void Stored_results_are_shown_in_english_and_left_alone_in_spanish(string stored, string english)
    {
        var localizer = new MessageLocalizer();
        Assert.Equal(english, localizer.Show(stored, "en"));
        Assert.Equal(stored, localizer.Show(stored, "es"));
    }

    [Fact]
    public void A_stored_result_without_template_or_without_localizer_is_shown_as_is()
    {
        var localizer = new MessageLocalizer();
        Assert.Equal("Algo que el código ya no escribe.", localizer.Show("Algo que el código ya no escribe.", "en"));
        Assert.Null(localizer.Show(null, "en"));
        Assert.Equal("2 enviado(s), 0 omitido(s), 1 con error.", ((IMessageLocalizer?)null).Show("2 enviado(s), 0 omitido(s), 1 con error.", "en"));
    }

    [Fact]
    public async Task Job_result_and_error_are_translated_by_the_jobs_endpoint()
    {
        await using var f = await WmsFixture.CreateAsync();
        f.Db.ScheduledJobs.Add(new ScheduledJob
        {
            TenantId = WmsFixture.TenantId, JobKey = JobKeys.Test, IsEnabled = true, LastStatus = JobStatuses.Failed,
            LastMessage = "3 enviados, 1 sin teléfono, 0 por reintentar.", LastError = "El trabajo superó su tiempo máximo o se interrumpió.", CreatedAtUtc = DateTime.UtcNow,
        });
        f.Db.ScheduledJobRuns.Add(new ScheduledJobRun { TenantId = WmsFixture.TenantId, JobKey = JobKeys.Test, StartedUtc = DateTime.UtcNow, Status = JobStatuses.Ok, Message = "Prueba completada.", InstanceId = "x" });
        await f.Db.SaveChangesAsync();
        f.Db.ChangeTracker.Clear();
        var runner = new ScheduledJobRunner(f.Services.GetRequiredService<IServiceScopeFactory>(), [new TestJob()], NullLogger<ScheduledJobRunner>.Instance);
        var svc = new ScheduledJobService(f.Db, f.Tenant, runner, new MessageLocalizer());

        f.Tenant.Lang = LangFromAcceptLanguage("en");
        var job = await svc.GetAsync(JobKeys.Test, default);
        Assert.Equal("3 sent, 1 without a phone, 0 to retry.", job.LastMessage);
        Assert.Equal("The job exceeded its maximum run time or was interrupted.", job.LastError);
        Assert.Equal("Test completed.", (await svc.RunsAsync(JobKeys.Test, 10, default)).Single().Message);

        f.Tenant.Lang = LangFromAcceptLanguage("es");
        job = await svc.GetAsync(JobKeys.Test, default);
        Assert.Equal("3 enviados, 1 sin teléfono, 0 por reintentar.", job.LastMessage);   // lo guardado no se toca
    }
}

public class StoredResultTextCompositeTests
{
    [Fact]
    public void Motivo_compuesto_traduce_el_tramo_que_tiene_plantilla()
    {
        var l = new Teikem.Infrastructure.Localization.MessageLocalizer();
        var r = l.Show("Hay líneas con errores; revise el detalle del envío. | Fila 3 · x: algo sin plantilla", "en");
        Assert.StartsWith("There are lines with errors; review the shipment detail. | ", r);
        Assert.EndsWith("Row 3 · x: algo sin plantilla", r);   // F4 (H3): el prefijo de la fila se traduce; el detalle sin plantilla, tal cual
    }
}
