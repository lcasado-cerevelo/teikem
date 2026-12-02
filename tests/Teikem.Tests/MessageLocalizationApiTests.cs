using System.Net;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ApplicationParts;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Teikem.Api.Auth;
using Teikem.Api.Middleware;
using Teikem.Domain.Fleet;
using Teikem.Domain.Trips;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Clients;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Localization;
using Teikem.Infrastructure.Notifications;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Plan de mensajes bilingües (F1) — de punta a punta por HTTP: un servidor Kestrel real (puerto libre de 127.0.0.1) con la misma
/// tubería del API (ExceptionHandlingMiddleware, autenticación, TenantContextMiddleware, autorización con
/// <see cref="ProblemAuthorizationResultHandler"/> y [RequirePermission], el 400 automático de MVC configurado por
/// <see cref="ModelStateMessages.AddTeikemProblemResponses"/>) y el diccionario incrustado real. Con 'Accept-Language: en' un 400
/// de campo, un 400 automático, un 404, un 409, un 422, un 401 y un 403 de permiso no traen texto en español; con 'es' traen el
/// texto de siempre. No hay WebApplicationFactory en las pruebas (sin paquete TestHost): por eso Kestrel en un puerto local.
/// </summary>
public class MessageLocalizationApiTests : IAsyncLifetime
{
    private WebApplication? _app;
    private HttpClient? _client;

    public async Task InitializeAsync()
    {
        var builder = WebApplication.CreateBuilder(new WebApplicationOptions { EnvironmentName = "Development", ApplicationName = typeof(MessageLocalizationApiTests).Assembly.GetName().Name });
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        builder.Logging.ClearProviders();
        var services = builder.Services;
        services.AddScoped<TenantContext>();
        services.AddScoped<ITenantContext>(sp => sp.GetRequiredService<TenantContext>());
        var dbOptions = new DbContextOptionsBuilder<TeikemDbContext>().UseInMemoryDatabase("loc-api-" + Guid.NewGuid()).Options;
        services.AddScoped(sp => new TeikemDbContext(dbOptions, sp.GetRequiredService<TenantContext>()));
        services.AddSingleton<IMessageLocalizer, MessageLocalizer>();
        services.AddControllers()
            .ConfigureApplicationPartManager(m =>
            {
                m.ApplicationParts.Clear();
                m.ApplicationParts.Add(new AssemblyPart(typeof(LocalizationProbeController).Assembly));
            })
            .AddJsonOptions(o =>
            {
                o.JsonSerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull;
                o.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter());
            })
            .AddTeikemProblemResponses();
        services.AddAuthentication(ProbeAuthHandler.Scheme).AddScheme<AuthenticationSchemeOptions, ProbeAuthHandler>(ProbeAuthHandler.Scheme, _ => { });
        services.AddSingleton<IAuthorizationPolicyProvider, PermissionPolicyProvider>();
        services.AddSingleton<IAuthorizationHandler, AccessTokenHandler>();   // sin PermissionHandler: ningún permiso se cumple → 403
        services.AddSingleton<IAuthorizationMiddlewareResultHandler, ProblemAuthorizationResultHandler>();
        services.AddAuthorization(o => o.DefaultPolicy = new AuthorizationPolicyBuilder().RequireAuthenticatedUser().AddRequirements(new AccessTokenRequirement()).Build());

        _app = builder.Build();
        _app.UseRouting();
        _app.UseMiddleware<ExceptionHandlingMiddleware>();
        _app.UseAuthentication();
        _app.UseMiddleware<TenantContextMiddleware>();
        _app.UseAuthorization();
        _app.MapControllers();
        await _app.StartAsync();
        var address = _app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First();
        _client = new HttpClient { BaseAddress = new Uri(address) };
    }

    public async Task DisposeAsync()
    {
        _client?.Dispose();
        if (_app is not null) await _app.DisposeAsync();
    }

    private async Task<(HttpStatusCode Status, JsonElement Body, string Raw)> SendAsync(HttpMethod method, string path, string lang, string? json = null, bool authenticated = false)
    {
        using var request = new HttpRequestMessage(method, path);
        request.Headers.TryAddWithoutValidation("Accept-Language", lang);
        if (authenticated) request.Headers.TryAddWithoutValidation(ProbeAuthHandler.Header, "1");
        if (json is not null) request.Content = new StringContent(json, Encoding.UTF8, "application/json");
        using var response = await _client!.SendAsync(request);
        var raw = await response.Content.ReadAsStringAsync();
        var body = string.IsNullOrEmpty(raw) ? default : JsonDocument.Parse(raw).RootElement.Clone();
        return (response.StatusCode, body, raw);
    }

    /// <summary>Ningún texto en español: ni letras acentuadas/ñ/¿¡ ni palabras de enlace típicas.</summary>
    private static void AssertNoSpanish(string raw)
    {
        var text = string.Join(" | ", Strings(JsonDocument.Parse(raw).RootElement));   // los textos ya sin escapes
        Assert.DoesNotContain(text, c => "áéíóúñÁÉÍÓÚÑ¿¡".Contains(c));
        foreach (var word in new[] { " no ", " el ", " la ", " está ", " campo ", "encontrad", "Datos " })
            Assert.DoesNotContain(word, text, StringComparison.OrdinalIgnoreCase);
    }

    private static IEnumerable<string> Strings(JsonElement e) => e.ValueKind switch
    {
        JsonValueKind.String => new[] { e.GetString()! },
        JsonValueKind.Object => e.EnumerateObject().SelectMany(p => Strings(p.Value)),
        JsonValueKind.Array => e.EnumerateArray().SelectMany(Strings),
        _ => Array.Empty<string>(),
    };

    public static IEnumerable<object[]> Cases() => new[]
    {
        new object[] { "POST", "/probe/field", null!, false, 400, "validation", "The dispatch zone is inactive.", DriverRules.ZoneInactiveMessage },
        new object[] { "POST", "/probe/model", "{\"qty\":\"abc\"}", false, 400, "validation", "Invalid data.", ValidationException.InvalidDataMessage },
        new object[] { "GET", "/probe/missing", null!, false, 404, "not_found", "Client 'C-1' not found.", "Cliente 'C-1' no encontrado." },
        new object[] { "POST", "/probe/conflict", null!, false, 409, "conflict", "The client is inactive; only its history can be viewed.", ClientQueries.ClientInactiveMessage },
        new object[] { "POST", "/probe/status", null!, false, 422, "status_rule", "Product SKU-9 is inactive; it does not accept inventory receipts.", InventoryRules.ProductInactiveMessage("SKU-9") },
        new object[] { "GET", "/probe/permission", null!, true, 403, "forbidden", "You do not have permission for this action.", ForbiddenException.DefaultMessage },
        new object[] { "GET", "/probe/permission", null!, false, 401, "unauthorized", "Not authenticated.", UnauthorizedException.DefaultMessage },
        new object[] { "GET", "/probe/module", null!, false, 403, "module_disabled", "The 'WMS' module is not enabled for this company.", "El módulo 'WMS' no está habilitado para esta compañía." },
        // Los dos «sitios parciales» de F1: el 422 de ReappearedOrderService con el mensaje del escaneo Outbound (route.Message) y el
        // 400 de la vista previa de avisos con el motivo de omisión del proveedor (content.SkipReason). El middleware los traduce.
        new object[] { "POST", "/probe/scan-route", null!, false, 422, "status_rule", "The postal code or town belongs to several zones (Z1, Z2); it is left unassigned.", "El código postal o pueblo pertenece a varias zonas (Z1, Z2); queda sin asignar." },
        new object[] { "POST", "/probe/skip-reason", null!, false, 400, "validation", "Sales order OV-00012 was cancelled before the notice was sent.", "La orden OV-00012 se canceló antes de enviar el aviso." },
    };

    [Theory]
    [MemberData(nameof(Cases))]
    public async Task Errors_come_back_in_the_language_of_the_request(string method, string path, string? json, bool authenticated, int status, string code, string english, string spanish)
    {
        var en = await SendAsync(new HttpMethod(method), path, "en-US,en;q=0.9", json, authenticated);
        Assert.Equal(status, (int)en.Status);
        Assert.Equal(code, en.Body.GetProperty("code").GetString());
        Assert.Equal(english, en.Body.GetProperty("title").GetString());
        AssertNoSpanish(en.Raw);

        var es = await SendAsync(new HttpMethod(method), path, "es-MX,es;q=0.9", json, authenticated);
        Assert.Equal(status, (int)es.Status);
        Assert.Equal(code, es.Body.GetProperty("code").GetString());
        Assert.Equal(spanish, es.Body.GetProperty("title").GetString());
    }

    [Fact]
    public async Task Field_errors_of_the_automatic_400_are_translated_too()
    {
        var en = await SendAsync(HttpMethod.Post, "/probe/model", "en", "{\"qty\":\"abc\"}");
        var errors = en.Body.GetProperty("errors");
        Assert.Contains(errors.EnumerateObject(), p => p.Value.EnumerateArray().Any(v => v.GetString() == "The value of the 'qty' field does not have the expected format."));
        AssertNoSpanish(en.Raw);

        var es = await SendAsync(HttpMethod.Post, "/probe/model", "es", "{\"qty\":\"abc\"}");
        Assert.Contains(es.Body.GetProperty("errors").EnumerateObject(), p => p.Value.EnumerateArray().Any(v => v.GetString() == "El valor del campo 'qty' no tiene el formato esperado."));

        var field = await SendAsync(HttpMethod.Post, "/probe/field", "en");
        Assert.Equal("The dispatch zone is inactive.", field.Body.GetProperty("errors").GetProperty("dispatchZoneId")[0].GetString());
    }
}

/// <summary>Autenticación de prueba: con la cabecera X-Probe-User hay sesión (sin compañía); sin ella, reto 401.</summary>
public sealed class ProbeAuthHandler(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder)
    : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    public const string Scheme = "Probe";
    public const string Header = "X-Probe-User";

    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        if (!Request.Headers.ContainsKey(Header)) return Task.FromResult(AuthenticateResult.NoResult());
        var identity = new ClaimsIdentity(new[] { new Claim(TeikemClaims.Subject, "1") }, Scheme);
        return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), Scheme)));
    }
}

public sealed record ProbeBody(int Qty);

/// <summary>Controlador de la prueba de punta a punta: cada acción provoca un error de dominio con mensajes reales.</summary>
[ApiController]
[Route("probe")]
public sealed class LocalizationProbeController : ControllerBase
{
    [HttpPost("field")]
    public IActionResult FieldProbe() => throw new ValidationException("dispatchZoneId", DriverRules.ZoneInactiveMessage);

    [HttpPost("model")]
    public IActionResult ModelProbe(ProbeBody body) => Ok(body);

    [HttpGet("missing")]
    public IActionResult MissingProbe() => throw new NotFoundException("Cliente", "C-1");

    [HttpPost("conflict")]
    public IActionResult ConflictProbe() => throw new ConflictException(ClientQueries.ClientInactiveMessage);

    [HttpPost("status")]
    public IActionResult StatusProbe() => throw new StatusRuleException(InventoryRules.ProductInactiveMessage("SKU-9"));

    [HttpGet("permission")]
    [RequirePermission("orders.delete")]
    public IActionResult PermissionProbe() => Ok();

    [HttpGet("module")]
    public IActionResult ModuleProbe() => throw new ModuleDisabledException("WMS");

    /// <summary>Como ReappearedOrderService: <c>throw new StatusRuleException(route.Message)</c> con el mensaje (en español) del escaneo.</summary>
    [HttpPost("scan-route")]
    public IActionResult ScanRouteProbe()
    {
        var decision = OutboundScanRules.Decide(new ScanFacts(1, null, "O-1", null, null, new ScanZone(null, true, new[] { "Z2", "Z1" }), null, new DateOnly(2026, 12, 2)));
        throw new StatusRuleException(decision.Message);
    }

    /// <summary>Como la vista previa de avisos: <c>throw new ValidationException("reference", content.SkipReason)</c>.</summary>
    [HttpPost("skip-reason")]
    public IActionResult SkipReasonProbe()
    {
        var content = NotificationContent.Skip(SalesOrderEmailContent.CancelledReason("OV-00012"));
        throw new ValidationException("reference", content.SkipReason!);
    }
}
