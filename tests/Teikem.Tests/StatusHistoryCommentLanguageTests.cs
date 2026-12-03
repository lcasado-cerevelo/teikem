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
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Teikem.Api.Auth;
using Teikem.Api.Controllers;
using Teikem.Api.Middleware;
using Teikem.Domain.Clients;
using Teikem.Domain.Orders;
using Teikem.Domain.Sales;
using Teikem.Domain.Trips;
using Teikem.Domain.Wms;
using Teikem.Infrastructure;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Localization;
using Teikem.Infrastructure.Services;
using Teikem.Tests.Localization;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Mensajes bilingües F4 (H2, plan §6.2-8, §6.4 y §6.5) — comentarios que el SISTEMA escribe en el historial de estatus. Se siguen guardando en español y se
/// traducen al mostrarlos en el idioma de la petición (StatusService.GetHistoryAsync y TraceabilityService, con StoredResultText.Show). Puras: cada ayudante
/// de comentario (con y sin sus partes opcionales) sale entero en inglés y el texto libre de una persona o un comentario viejo sin plantilla, tal cual; la
/// cosecha encuentra los comentarios que llegan a TransitionAsync. Con SQL Server REAL (los tres scripts de producción; se omiten sin TEIKEM_TEST_SQLSERVER):
/// una orden de venta solicitada con el crédito excedido (la transición escribe el comentario del override) y GET /api/v1/status/history por HTTP con
/// Accept-Language en/es.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class StatusHistoryCommentLanguageTests(RealOrdersFixture fx)
{
    private static readonly MessageLocalizer Localizer = new();

    private static string? En(string? stored) => Localizer.Show(stored, "en");

    // ---------------------------------------------------------------- ayudantes de comentario (puras)

    public static TheoryData<string, string> SystemComments() => new()
    {
        // clientes: una frase completa por caso (con o sin límite, término y nota)
        { ClientProspectRules.ApprovalComment("Ana Ruiz", 1500m, "Net 30", null), "Approved by Ana Ruiz: credit limit $1,500.00, term Net 30." },
        { ClientProspectRules.ApprovalComment("Ana Ruiz", null, "Net 30", null), "Approved by Ana Ruiz: no credit limit, term Net 30." },
        { ClientProspectRules.ApprovalComment("Ana Ruiz", 1500m, null, null), "Approved by Ana Ruiz: credit limit $1,500.00, no term." },
        { ClientProspectRules.ApprovalComment("Ana Ruiz", null, " ", null), "Approved by Ana Ruiz: no credit limit, no term." },
        { ClientProspectRules.ApprovalComment("Ana Ruiz", 1500m, "Net 30", " Buen cliente. "), "Approved by Ana Ruiz: credit limit $1,500.00, term Net 30. Buen cliente." },
        { ClientProspectRules.ApprovalComment("Ana Ruiz", null, null, "Buen cliente."), "Approved by Ana Ruiz: no credit limit, no term. Buen cliente." },
        { ClientProspectRules.RejectionComment("Ana Ruiz", 2, "Sin documentos"), "Rejected by Ana Ruiz (2 open order(s) cancelled): Sin documentos" },
        // la app del chofer: con o sin quién lo entregó y la distancia
        { DriverAppRules.PickedComment("Juan", null, null), "Picked up from the app by Juan." },
        { DriverAppRules.PickedComment("Juan", null, 12), "Picked up from the app by Juan 12 m from the address." },
        { DriverAppRules.PickedComment("Juan", "Pedro", null), "Picked up from the app by Juan (delivered by Pedro)." },
        { DriverAppRules.PickedComment("Juan", "Pedro", 12), "Picked up from the app by Juan (delivered by Pedro) 12 m from the address." },
        { DriverAppRules.PickupFailedComment("Cerrado", null, null), "Not picked up from the app: Cerrado." },
        { DriverAppRules.PickupFailedComment("Cerrado", null, 40), "Not picked up from the app: Cerrado (40 m from the address)." },
        { DriverAppRules.PickupFailedComment("Cerrado", "Volver mañana", null), "Not picked up from the app: Cerrado — Volver mañana." },
        { DriverAppRules.PickupFailedComment("Cerrado", "Volver mañana", 40), "Not picked up from the app: Cerrado — Volver mañana (40 m from the address)." },
        { DriverAppRules.DeliveredComment("Juan"), "Delivered from the app by Juan." },
        { DriverAppRules.FailedComment("Cerrado"), "Not delivered from the app: Cerrado" },
        // rutas, despacho y calle
        { DispatchBatchRules.OrderDispatchedComment("2026-0042"), "Dispatched on route 2026-0042" },
        { DispatchBatchRules.DefaultDispatchComment, "Route dispatched" },
        { DispatchBatchRules.DispatchStepComment, "Automatic step on dispatch" },
        { RouteEditRules.TripOptimizedComment(3), "Route optimized (version 3)" },
        { DriverAppRules.DeclinedComment("Sin espacio"), "Not accepted by the driver: Sin espacio" },
        { StreetAssignRules.AssignedComment("2026-0042"), "Assigned from the street to route 2026-0042" },
        { ScanActions.MovedBackComment("PKG-7", "En almacén"), "Moved back to «En almacén» when scanning piece PKG-7" },
        // órdenes de venta: el override de crédito (con y sin nota) y la modificación que reabre el empaque
        { string.Format(OrderStatusService.CreditOverrideCommentFormat, "Ana Ruiz", "1.00", "0.00", "10.00"), "Credit limit exceeded, authorized by Ana Ruiz (limit 1.00, outstanding 0.00, this order 10.00)" },
        { string.Format(OrderStatusService.CreditOverrideCommentWithNoteFormat, "Ana Ruiz", "1.00", "0.00", "10.00", "Lo autorizo yo"), "Credit limit exceeded, authorized by Ana Ruiz (limit 1.00, outstanding 0.00, this order 10.00) — Lo autorizo yo" },
        { SalesOrderService.ChangeHistoryComment(4), "Modification #4" },
        { PickBatchRules.ReopenHistoryComment(SalesOrderService.ChangeReopenComment(4, "OV-00012", "Pidió dos más"), "ORD-9"), "Pack batch reopened: Modification #4 of OV-00012: Pidió dos más (shipment ORD-9 voided)" },
        { PickBatchRules.ReopenHistoryComment("Caja equivocada", "ORD-9"), "Pack batch reopened: Caja equivocada (shipment ORD-9 voided)" },
        // almacén, compras y conteos
        { ReconciliationRules.OpenedComment(5m, 3m), "Ledger 5, balance 3." },
        { CycleCountRules.OfflineFinishComment, "Counted without a signal." },
        { CycleCountService.AutoCloseComment, "Automatic close: the count matches." },
        { PurchaseOrderImportService.SentComment, "Imported: marked as sent on import." },
        { PurchaseShortageService.AllResolvedComment, "Shortages resolved: the purchase order has no pending quantities." },
        { OrderCompletionApplier.CommentFor("FAC-001"), "Closed by document: FAC-001." },
        { PortalUserService.ClientAddedComment, "Client added to an existing portal account" },
    };

    [Theory]
    [MemberData(nameof(SystemComments))]
    public void A_system_comment_is_shown_whole_in_english_and_as_stored_in_spanish(string stored, string english)
    {
        Assert.Equal(english, En(stored));
        Assert.Equal(stored, Localizer.Show(stored, "es"));   // en español, lo guardado tal cual
    }

    [Fact]
    public void Free_text_and_old_comments_without_template_are_shown_as_they_are()
    {
        Assert.Equal("Lo pidió el cliente por teléfono", En("Lo pidió el cliente por teléfono"));   // texto libre de una persona
        Assert.Equal("Comentario viejo que nadie tradujo.", En("Comentario viejo que nadie tradujo."));
        Assert.Null(En(null));
        Assert.Equal(string.Empty, En(string.Empty));
        // sin traductor (un servicio armado a mano en una prueba vieja): tal cual
        Assert.Equal(DispatchBatchRules.DefaultDispatchComment, ((Teikem.Infrastructure.Abstractions.IMessageLocalizer?)null).Show(DispatchBatchRules.DefaultDispatchComment, "en"));
    }

    [Fact]
    public void The_credit_comment_without_figures_is_also_translated()
    {
        // quien no ve precios recibe el comentario sin el paréntesis de cifras (Lote 39): también se traduce
        var stored = string.Format(OrderStatusService.CreditOverrideCommentFormat, "Ana Ruiz", "1.00", "0.00", "10.00");
        Assert.Equal("Credit limit exceeded, authorized by Ana Ruiz", En(Teikem.Infrastructure.Orders.OrderPriceRules.RedactHistoryComment(stored, canView: false)));
    }

    // ---------------------------------------------------------------- la cosecha (pura)

    [Fact]
    public void The_harvest_finds_the_comments_that_reach_the_status_engine()
    {
        var report = MessageHarvester.RunOnSources(new[]
        {
            ("src/Teikem.Infrastructure/Services/StatusService.cs", """
                public sealed class StatusService
                {
                    public Task<int> TransitionAsync(string domain, string entity, int id, int from, string to, string? comment, CancellationToken ct) => Task.FromResult(0);
                    public Task<int> AdvanceSkippingAsync(string domain, string entity, int id, int from, string[] steps, string? comment, CancellationToken ct) => Task.FromResult(0);
                }
                """),
            ("src/Teikem.Infrastructure/Services/PruebaService.cs", """
                public static class PruebaRules
                {
                    public static string ClosedComment(string doc) => $"Cerrada de prueba por {doc}.";
                }
                public sealed class PruebaService(StatusService statuses)
                {
                    public const string ImportedComment = "Importada de prueba al importar.";
                    private static string? Clean(string? c) => string.IsNullOrWhiteSpace(c) ? null : c.Trim();
                    public async Task RunAsync(int n, string? free)
                    {
                        await statuses.TransitionAsync("d", "e", 1, 2, "X", $"Envío de prueba {n} cancelado", default);
                        await statuses.AdvanceSkippingAsync("d", "e", 1, 2, new[] { "X" }, PruebaRules.ClosedComment("F-1"), default);
                        var comment = Clean(ImportedComment);
                        await statuses.TransitionAsync("d", "e", 1, 2, "X", comment, default);
                        await statuses.TransitionAsync("d", "e", 1, 2, "X", free, default);
                    }
                }
                """),
        });
        var templates = report.Messages.Select(m => m.Template).ToHashSet(StringComparer.Ordinal);
        Assert.Contains("Envío de prueba {0} cancelado", templates);       // cadena interpolada en el sitio
        Assert.Contains("Cerrada de prueba por {0}.", templates);          // ayudante XxxComment(…)
        Assert.Contains("Importada de prueba al importar.", templates);    // constante XxxComment que llega por una variable (por nombre)
        Assert.Contains(report.Sites, s => s.ExceptionType == "sink:StatusService.TransitionAsync");
        Assert.Contains(report.Sites, s => s.ExceptionType == "sink:StatusService.AdvanceSkippingAsync");
    }

    // ---------------------------------------------------------------- con SQL Server real y HTTP

    [SqlServerFact]
    public async Task The_status_history_endpoint_shows_system_comments_in_the_language_of_the_request()
    {
        var w = await fx.NewWorldAsync("Historial F4", products: 1);
        await w.ExecAsync($"UPDATE dbo.Client SET CreditLimit = 1.00 WHERE ClientId = {w.ClientId}");   // cualquier orden excede el crédito
        var draft = await w.DraftAsync(0, 2m);
        await using (var s = w.Scope())   // quien solicita tiene orders.credit_override (administrador de la plataforma): la transición escribe el comentario
            await s.Get<SalesOrderService>().RequestAsync(draft.PublicId, new SalesOrderRequestRequest(OverrideCredit: true, Comment: "Lo autorizo yo"), default);
        var orderId = await w.ScalarAsync<int>($"SELECT SalesOrderId FROM dbo.SalesOrder WHERE PublicId = '{draft.PublicId}'");

        // lo guardado sigue en español
        var stored = await w.ScalarAsync<string>($"SELECT TOP (1) Comment FROM dbo.EntityStatusHistory WHERE TenantId = {w.TenantId} AND EntityId = {orderId} AND Comment IS NOT NULL ORDER BY EntityStatusHistoryId DESC");
        Assert.StartsWith(OrderStatusService.CreditOverrideCommentPrefix, stored);
        Assert.Contains("(límite 1.00, en curso ", stored);
        Assert.EndsWith(" — Lo autorizo yo", stored);

        // un comentario viejo (sin plantilla) y uno del sistema escrito antes de esta fase, en la misma orden
        const string old = "Comentario viejo que nadie tradujo.";
        var copy = $"INSERT INTO dbo.EntityStatusHistory (TenantId, EntityTypeLookupId, EntityId, FromStatusCodeId, ToStatusCodeId, Comment, ChangedAtUtc, ChangedBy, IsSkipped) " +
                   $"SELECT TOP (1) TenantId, EntityTypeLookupId, EntityId, FromStatusCodeId, ToStatusCodeId, N'{{0}}', DATEADD(SECOND, {{1}}, ChangedAtUtc), ChangedBy, 0 FROM dbo.EntityStatusHistory " +
                   $"WHERE TenantId = {w.TenantId} AND EntityId = {orderId} AND Comment IS NOT NULL ORDER BY EntityStatusHistoryId DESC";
        await w.ExecAsync(string.Format(copy, old, 1));
        await w.ExecAsync(string.Format(copy, SalesOrderService.ChangeHistoryComment(1), 2));

        await using var server = await StatusHistoryApiServer.StartAsync(fx.ConnectionString!);
        async Task<List<string?>> CommentsAsync(string lang)
        {
            var (status, body) = await server.GetAsync($"/api/v1/status/history/{SalesCodes.EntityType}/{orderId}", lang, w.UserId, w.TenantId);
            Assert.True(status == HttpStatusCode.OK, $"{(int)status}: {body}");
            return body.EnumerateArray().Select(h => h.TryGetProperty("comment", out var c) && c.ValueKind == JsonValueKind.String ? c.GetString() : null).ToList();
        }

        var en = await CommentsAsync("en-US,en;q=0.9,es;q=0.5");
        var credit = Assert.Single(en, c => c is not null && c.StartsWith("Credit limit exceeded, authorized by ", StringComparison.Ordinal));
        Assert.Contains("(limit 1.00, outstanding ", credit);
        Assert.Contains(", this order ", credit);
        Assert.EndsWith(" — Lo autorizo yo", credit);   // la nota de la persona va tal cual
        Assert.DoesNotContain("límite", credit);
        Assert.Contains("Modification #1", en);
        Assert.Contains(old, en);                       // lo viejo sin plantilla: tal cual

        var es = await CommentsAsync("es-MX");
        Assert.Contains(stored, es);
        Assert.Contains(SalesOrderService.ChangeHistoryComment(1), es);
        Assert.Contains(old, es);

        // y la base no cambió
        Assert.Equal(stored, await w.ScalarAsync<string>($"SELECT TOP (1) Comment FROM dbo.EntityStatusHistory WHERE TenantId = {w.TenantId} AND EntityId = {orderId} AND Comment LIKE N'Crédito%'"));
    }
}

/// <summary>
/// Servidor Kestrel de prueba (127.0.0.1, puerto libre) con el DI REAL de la infraestructura sobre la base real y la tubería del API: ExceptionHandlingMiddleware,
/// autenticación de prueba por cabeceras y TenantContextMiddleware (idioma de la petición). Solo expone el StatusController real. Sin trabajos de fondo y sin correo.
/// </summary>
internal sealed class StatusHistoryApiServer : IAsyncDisposable
{
    private readonly WebApplication _app;
    private readonly HttpClient _client;

    private StatusHistoryApiServer(WebApplication app, HttpClient client) { _app = app; _client = client; }

    public static async Task<StatusHistoryApiServer> StartAsync(string connectionString)
    {
        var builder = WebApplication.CreateBuilder(new WebApplicationOptions { EnvironmentName = "Development", ApplicationName = typeof(StatusHistoryApiServer).Assembly.GetName().Name });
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
                m.ApplicationParts.Add(new AssemblyPart(typeof(StatusController).Assembly));
                foreach (var p in m.FeatureProviders.OfType<ControllerFeatureProvider>().ToList()) m.FeatureProviders.Remove(p);
                m.FeatureProviders.Add(new OnlyStatusController());
            })
            .AddJsonOptions(o => o.JsonSerializerOptions.DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)
            .AddTeikemProblemResponses();
        services.AddAuthentication(HeaderAuthHandler.Scheme).AddScheme<AuthenticationSchemeOptions, HeaderAuthHandler>(HeaderAuthHandler.Scheme, _ => { });
        services.AddSingleton<IAuthorizationPolicyProvider, PermissionPolicyProvider>();
        services.AddScoped<IAuthorizationHandler, PermissionHandler>();
        services.AddSingleton<IAuthorizationHandler, AccessTokenHandler>();
        services.AddSingleton<IAuthorizationMiddlewareResultHandler, ProblemAuthorizationResultHandler>();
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
        return new StatusHistoryApiServer(app, new HttpClient { BaseAddress = new Uri(address) });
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

    private sealed class OnlyStatusController : ControllerFeatureProvider
    {
        protected override bool IsController(TypeInfo typeInfo) => typeInfo.AsType() == typeof(StatusController);
    }
}
