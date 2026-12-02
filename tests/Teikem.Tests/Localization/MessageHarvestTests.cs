using System.Text.Encodings.Web;
using System.Text.Json;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Teikem.Infrastructure.Exceptions;
using Xunit;

namespace Teikem.Tests.Localization;

/// <summary>
/// Plan de mensajes bilingües (4.3 y 5): pruebas del cosechador de mensajes. (1) Valida el cosechador con código de ejemplo
/// embebido; (2) comprueba que su regla de plantilla coincide con la de <c>MessageHandler</c>; (3) si existe la variable de
/// entorno <c>MESSAGE_HARVEST_OUT</c>, vuelca la cosecha del código real (un JSON por módulo y <c>resumen.json</c>). El volcado
/// no falla sin la variable.
/// </summary>
public class MessageHarvestTests
{
    private const string SampleExceptions = """
        namespace Teikem.Infrastructure.Exceptions;
        public abstract class TeikemException(string message, int statusCode, string code) : System.Exception(message) { }
        public sealed class NotFoundException(string what, object? key = null, bool feminine = false) : TeikemException(what, 404, "not_found");
        public static class NotFoundTemplates
        {
            public const string WithKey = "{0} '{1}' no encontrado.";
            public const string WithKeyFeminine = "{0} '{1}' no encontrada.";
            public const string NoKey = "{0} no encontrado.";
            public const string NoKeyFeminine = "{0} no encontrada.";
        }
        public sealed class ValidationException : TeikemException
        {
            public const string InvalidDataMessage = "Datos inválidos.";
            public ValidationException(string message) : base(message, 400, "validation") { }
            public ValidationException(string field, string message) : base(message, 400, "validation") { }
            public ValidationException(System.Collections.Generic.IDictionary<string, string[]> errors) : base(InvalidDataMessage, 400, "validation") { }
        }
        public sealed class ConflictException(string message) : TeikemException(message, 409, "conflict");
        public sealed class StatusRuleException(string message) : TeikemException(message, 422, "status_rule");
        public sealed class ForbiddenException(string message = "No tiene permiso para esta acción.") : TeikemException(message, 403, "forbidden");
        public sealed class ModuleDisabledException(string moduleKey) : TeikemException($"El módulo '{moduleKey}' no está habilitado para esta compañía.", 403, "module_disabled");
        public sealed class PinLockedException() : TeikemException(PinRules.LockedMessage, 423, "pin_locked");
        public sealed class ShortageException(string message) : TeikemException(message, 409, "insufficient_stock");
        """;

    private const string SampleRules = """
        namespace Teikem.Domain.Wms;
        public static class InventoryRules
        {
            public const string ReleaseExceedsReserved = "No puede liberar más de lo apartado.";
            public const string SerieExhaustedFormat = "Serie {0} agotada; quedan {1:N0}.";
            public const string ErrorCode = "legal_required";
            public static string ProductInactiveMessage(string sku) => $"El producto '{sku}' está inactivo.";
            public static string? CheckQuantity(decimal qty)
            {
                if (qty <= 0) return "La cantidad debe ser mayor que cero.";
                if (qty > 1000) return $"La cantidad {qty:N2} supera el máximo.";
                return null;
            }
            public static bool TryReserve(int qty, out string? error)
            {
                error = qty > 5 ? "No hay existencia suficiente." : null;
                return error is null;
            }
            public static (bool Ok, string? Error) Validate(int n) => n < 0 ? (false, "El número no puede ser negativo.") : (true, null);
        }
        public static class PinRules
        {
            public const string LockedMessage = "El PIN está bloqueado; espere 15 minutos.";
        }
        public static class LabelTexts
        {
            public const string Unused = "Texto de etiqueta que ningún throw usa.";
            public const string Url = "https://teikem.app/errors/";
        }
        """;

    private const string SampleService = """
        using Teikem.Infrastructure.Exceptions;
        using Teikem.Domain.Wms;
        using R = Teikem.Domain.Wms.InventoryRules;
        namespace Teikem.Infrastructure.Services;
        public sealed class StockService
        {
            private const string ClientInactiveMessage = "El cliente está inactivo.";
            public void Run(string name, decimal total, decimal limit, int n, string? sku, Dto dto, bool flag)
            {
                throw new ConflictException("El cliente no existe.");
                throw new ValidationException("total", $"El total {total:N2} supera {limit,8}.");
                throw new ValidationException($"Use {{client}} en {name}.");
                throw new ConflictException("Primera parte " + "segunda.");
                throw new ConflictException("Hola " + name + ", revise el pedido.");
                throw new StatusRuleException(string.Format(R.SerieExhaustedFormat, n, 3));
                throw new ConflictException(InventoryRules.ReleaseExceedsReserved);
                throw new StatusRuleException(InventoryRules.ProductInactiveMessage(sku!));
                throw new ConflictException(flag ? "Rama verdadera." : "Rama falsa.");
                throw new ConflictException(ClientInactiveMessage);
                throw new NotFoundException("Cliente");
                throw new NotFoundException("Zona de despacho", n, feminine: true);
                throw new ForbiddenException();
                throw new ModuleDisabledException("COD");
                throw new PinLockedException();
                throw new ShortageException("Falta existencia del producto.");
                throw new ValidationException(new System.Collections.Generic.Dictionary<string, string[]> { ["sku"] = new[] { "El SKU es obligatorio." } });
                var errors = new System.Collections.Generic.Dictionary<string, string[]>();
                errors["qty"] = ["La cantidad es obligatoria."];
                errors.Add("bin", new[] { $"La ubicación {name} no existe." });
                throw new ValidationException(errors);
                if (R.CheckQuantity(total) is { } err) throw new ValidationException("qty", err);
                if (!R.TryReserve(n, out var reserveError)) throw new ConflictException(reserveError!);
                var (ok, error) = R.Validate(n);
                if (!ok) throw new ValidationException(error!);
                throw Fail("Mensaje que pasa por un ayudante.");
                throw new ConflictException(dto.Reason);
                try { } catch (System.Exception ex) { throw new ConflictException(ex.Message); }
            }
            private static ValidationException Fail(string message) => new ValidationException(message);
        }
        public sealed record Dto(string Reason);
        """;

    private static HarvestReport Sample() => MessageHarvester.RunOnSources(new[]
    {
        ("src/Teikem.Infrastructure/Abstractions/Exceptions.cs", SampleExceptions),
        ("src/Teikem.Domain/Wms/InventoryRules.cs", SampleRules),
        ("src/Teikem.Infrastructure/Services/StockService.cs", SampleService),
    });

    private static HarvestedMessage Get(HarvestReport r, string template)
        => r.Messages.SingleOrDefault(m => m.Template == template)
           ?? throw new Xunit.Sdk.XunitException($"No se cosechó: «{template}». Cosechadas:\n" + string.Join("\n", r.Messages.Select(m => m.Template)));

    [Fact]
    public void Harvests_literals_interpolations_concatenations_formats_and_references()
    {
        var r = Sample();
        Get(r, "El cliente no existe.");
        Get(r, "El total {0} supera {1}.");                    // formato y alineación fuera de la plantilla
        Get(r, "Use {{client}} en {0}.");                      // llaves literales escapadas
        Get(r, "Primera parte segunda.");                      // concatenación de literales
        Get(r, "Hola {0}, revise el pedido.");                 // concatenación con valor
        Get(r, "Serie {0} agotada; quedan {1}.");              // string.Format(constante) con alias de using
        Get(r, "El producto '{0}' está inactivo.");            // método con $""
        Get(r, "Rama verdadera.");
        Get(r, "Rama falsa.");
        Get(r, "El cliente está inactivo.");                   // constante de la misma clase
        Get(r, "La cantidad debe ser mayor que cero.");        // patrón is { } err sobre un método con varios return
        Get(r, "La cantidad {0} supera el máximo.");
        Get(r, "No hay existencia suficiente.");               // out var
        Get(r, "El número no puede ser negativo.");            // deconstrucción de tupla
        Get(r, "Mensaje que pasa por un ayudante.");           // parámetro del ayudante → sus llamadas
        Get(r, "Falta existencia del producto.");              // subclase propia con (string message)
        Get(r, "El PIN está bloqueado; espere 15 minutos.");   // subclase propia con mensaje fijo
        Get(r, "No tiene permiso para esta acción.");          // valor por omisión
        Get(r, "El módulo '{0}' no está habilitado para esta compañía.");
    }

    [Fact]
    public void Referenced_constant_points_to_where_the_text_lives()
    {
        var m = Get(Sample(), "No puede liberar más de lo apartado.");
        Assert.Equal("Wms", m.Module);
        Assert.Contains(m.Origins, o => o.File == "src/Teikem.Domain/Wms/InventoryRules.cs" && o.Line == 4);
    }

    [Fact]
    public void NotFound_harvests_entity_and_matching_template()
    {
        var r = Sample();
        Assert.Equal("entity", Get(r, "Cliente").Kind);
        Assert.Equal("entity", Get(r, "Zona de despacho").Kind);
        Get(r, "{0} no encontrado.");
        Get(r, "{0} '{1}' no encontrada.");
        Assert.DoesNotContain(r.Messages, m => m.Template == "{0} '{1}' no encontrado.");
    }

    [Fact]
    public void Validation_errors_dictionary_values_are_harvested()
    {
        var r = Sample();
        Get(r, "Datos inválidos.");
        Get(r, "El SKU es obligatorio.");
        Get(r, "La cantidad es obligatoria.");
        Get(r, "La ubicación {0} no existe.");
    }

    [Fact]
    public void Message_members_are_harvested_even_if_unused_and_technical_ones_are_discarded()
    {
        var r = Sample();
        Assert.Equal("member", Get(r, "Texto de etiqueta que ningún throw usa.").Kind);
        Assert.Contains(r.Discarded, d => d.Template == "legal_required" && d.Reason.StartsWith("código técnico", StringComparison.Ordinal));
        Assert.Contains(r.Discarded, d => d.Template == "https://teikem.app/errors/" && d.Reason == "URL o ruta");
    }

    [Fact]
    public void Sites_report_unresolved_and_passthrough()
    {
        var r = Sample();
        var unresolved = Assert.Single(r.Sites, s => s.Resolution == SiteResolution.Unresolved);
        Assert.Equal("dto.Reason", unresolved.Argument);
        Assert.Single(r.Sites, s => s.Resolution == SiteResolution.Passthrough);
        Assert.All(r.Sites.Where(s => s.Argument != "dto.Reason" && s.Resolution != SiteResolution.Passthrough),
            s => Assert.Equal(SiteResolution.Resolved, s.Resolution));
    }

    [Theory]
    [InlineData("src/Teikem.Infrastructure/Services/SalesOrderService.cs", "Sales")]
    [InlineData("src/Teikem.Infrastructure/Services/PurchaseOrderService.cs", "Purchasing")]
    [InlineData("src/Teikem.Infrastructure/Services/DriverTripService.cs", "FleetTrips")]
    [InlineData("src/Teikem.Infrastructure/Services/OrderService.cs", "Orders")]
    [InlineData("src/Teikem.Infrastructure/Services/AuthService.Portal.cs", "Auth")]
    [InlineData("src/Teikem.Infrastructure/Services/PortalUserService.cs", "Portal")]
    [InlineData("src/Teikem.Infrastructure/Services/QuickBooksService.PurchaseOrders.cs", "Integrations")]
    [InlineData("src/Teikem.Domain/Wms/InventoryRules.cs", "Wms")]
    [InlineData("src/Teikem.Domain/Orders/CsvParser.cs", "Orders")]
    [InlineData("src/Teikem.Api/Middleware/TenantContextMiddleware.cs", "Api")]
    [InlineData("src/Teikem.Infrastructure/Persistence/DeadlockRules.cs", "System")]
    public void Module_is_stable(string path, string module) => Assert.Equal(module, MessageHarvester.Module(path));

    /// <summary>La regla del cosechador para $"…" es la misma que la de MessageHandler (plantilla que guarda la excepción).</summary>
    [Fact]
    public void Template_rule_matches_MessageHandler()
    {
        var name = "Ana";
        var total = 1234.5m;
        var n = 7;
        var cases = new (string Source, TeikemException Ex)[]
        {
            ("""$"El cliente '{name}' no existe." """, new ConflictException($"El cliente '{name}' no existe.")),
            ("""$"Total {total:N2} de {n,5} piezas." """, new ConflictException($"Total {total:N2} de {n,5} piezas.")),
            ("""$"Use {{client}} y {name}." """, new StatusRuleException($"Use {{client}} y {name}.")),
            ("""$"{n}{name}" """, new ValidationException("campo", $"{n}{name}")),
            ("""$"Sin valores {{x}}." """, new ConflictException($"Sin valores {{x}}.")),
        };
        foreach (var (source, ex) in cases)
        {
            var expr = (InterpolatedStringExpressionSyntax)SyntaxFactory.ParseExpression(source.Trim());
            var harvested = HarvestOne(expr.ToString());
            Assert.Equal(ex.Template ?? ex.Message, harvested);
        }
    }

    private static string HarvestOne(string interpolated)
    {
        var code = "using Teikem.Infrastructure.Exceptions; class C { void M(string name, decimal total, int n) { throw new ConflictException(" + interpolated + "); } }";
        var r = MessageHarvester.RunOnSources(new[] { ("src/Teikem.Infrastructure/Abstractions/Exceptions.cs", SampleExceptions), ("src/X/C.cs", code) });
        var site = r.Sites.Single(s => s.Origin.File == "src/X/C.cs");
        return Assert.Single(site.Templates);
    }

    [Fact]
    public void Format_parsing_strips_alignment_and_format()
    {
        Assert.True(MessageTemplateRule.TryParseFormat("Serie {0,-4:N0} de {1}", out var pieces));
        Assert.Equal("Serie {0} de {1}", MessageTemplateRule.Render(pieces));
        Assert.False(MessageTemplateRule.TryParseFormat("Use {client}", out _));
        Assert.False(MessageTemplateRule.TryParseFormat("Sin marcadores", out _));
    }

    /// <summary>
    /// Volcado de la cosecha del código real (herramienta de una sola vez): con MESSAGE_HARVEST_OUT=&lt;carpeta&gt; escribe
    /// &lt;carpeta&gt;/&lt;módulo&gt;.json ([{template, kind, origins}]), resumen.json (conteos, sitios sin resolver, descartes) y
    /// sitios.json (cada new XException(…) con su resolución y plantillas).
    /// Sin la variable solo comprueba que la cosecha corre sobre el código.
    /// </summary>
    [Fact]
    public void Dump_harvest_of_the_real_code()
    {
        var report = MessageHarvester.RunOnRepository();
        Assert.NotEmpty(report.Messages);
        Assert.NotEmpty(report.Sites);

        var outDir = Environment.GetEnvironmentVariable("MESSAGE_HARVEST_OUT");
        if (string.IsNullOrWhiteSpace(outDir)) return;
        Directory.CreateDirectory(outDir);
        var json = new JsonSerializerOptions { WriteIndented = true, Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

        foreach (var group in report.Messages.GroupBy(m => m.Module))
        {
            var items = group.Select(m => new { template = m.Template, kind = m.Kind, origins = m.Origins.Select(o => o.ToString()).ToList() }).ToList();
            File.WriteAllText(Path.Combine(outDir, group.Key + ".json"), JsonSerializer.Serialize(items, json));
        }

        var domainTypes = new[] { "ValidationException", "NotFoundException", "ConflictException", "StatusRuleException", "ForbiddenException", "UnauthorizedException", "PayloadTooLargeException", "RateLimitedException" };
        var exceptionSites = report.Sites.Where(s => s.ExceptionType != "api-body").ToList();
        var summary = new
        {
            totalUnique = report.Messages.Count,
            byModule = report.Messages.GroupBy(m => m.Module).OrderBy(g => g.Key, StringComparer.Ordinal).ToDictionary(g => g.Key, g => g.Count()),
            byKind = report.Messages.GroupBy(m => m.Kind).OrderBy(g => g.Key, StringComparer.Ordinal).ToDictionary(g => g.Key, g => g.Count()),
            discardedCount = report.Discarded.Count,
            sites = new
            {
                total = exceptionSites.Count,
                throwOfDomainTypes = exceptionSites.Count(s => s.IsThrow && domainTypes.Contains(s.ExceptionType)),
                byResolution = exceptionSites.GroupBy(s => s.Resolution.ToString()).ToDictionary(g => g.Key, g => g.Count()),
                apiBodies = report.Sites.Count(s => s.ExceptionType == "api-body"),
            },
            unresolved = report.Sites.Where(s => s.Resolution == SiteResolution.Unresolved)
                .Select(s => new { origin = s.Origin.ToString(), type = s.ExceptionType, argument = s.Argument, problems = s.Problems }).ToList(),
            partial = report.Sites.Where(s => s.Resolution == SiteResolution.Partial)
                .Select(s => new { origin = s.Origin.ToString(), type = s.ExceptionType, argument = s.Argument, templates = s.Templates, problems = s.Problems }).ToList(),
            passthrough = report.Sites.Where(s => s.Resolution == SiteResolution.Passthrough)
                .Select(s => new { origin = s.Origin.ToString(), type = s.ExceptionType, argument = s.Argument }).ToList(),
            discarded = report.Discarded.Select(d => new { template = d.Template, kind = d.Kind, reason = d.Reason, origins = d.Origins.Take(3).Select(o => o.ToString()).ToList() }).ToList(),
        };
        File.WriteAllText(Path.Combine(outDir, "resumen.json"), JsonSerializer.Serialize(summary, json));
        // Todos los sitios (para cruzarlos con el conteo de throw new … del código).
        var allSites = report.Sites.Select(s => new { origin = s.Origin.ToString(), type = s.ExceptionType, isThrow = s.IsThrow, resolution = s.Resolution.ToString(), argument = s.Argument, templates = s.Templates }).ToList();
        File.WriteAllText(Path.Combine(outDir, "sitios.json"), JsonSerializer.Serialize(allSites, json));
    }
}
