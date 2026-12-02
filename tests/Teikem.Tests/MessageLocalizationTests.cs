using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Teikem.Api.Middleware;
using Teikem.Domain.Catalogs;
using Teikem.Domain.Constants;
using Teikem.Domain.Entities;
using Teikem.Domain.Fleet;
using Teikem.Domain.Security;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Clients;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Localization;
using Teikem.Infrastructure.Persistence;
using Xunit;
using HttpJsonOptions = Microsoft.AspNetCore.Http.Json.JsonOptions;

namespace Teikem.Tests;

/// <summary>
/// Plan de mensajes bilingües (F1) — traductor de mensajes: las excepciones capturan la plantilla de las cadenas interpoladas
/// (mecanismo A), los textos armados con string.Format/constantes se reconocen por coincidencia inversa (B), las frases fijas por
/// texto exacto; sin traducción queda el español. Y el middleware (errores, idempotencia) responde en el idioma de la petición.
/// </summary>
public class MessageLocalizationTests
{
    private const string SerieAgotada = "Serie {0} agotada.";

    private static readonly MessageLocalizer L = new(new Dictionary<string, string>
    {
        ["El cliente '{0}' no existe ({1})."] = "Client '{0}' does not exist ({1}).",
        [SerieAgotada] = "Series {0} exhausted.",
        ["Frase fija."] = "Fixed phrase.",
        ["La caja {0} pesa {1} kg."] = "Box {0} weighs {1} kg.",
        ["Use {{llaves}} con {0}."] = "Use {{braces}} with {0}.",
        ["El SKU '{0}' ya existe."] = "SKU '{0}' already exists.",
        ["El módulo '{0}' no está habilitado para esta compañía."] = "The '{0}' module is not enabled for this company.",
        ["Datos inválidos."] = "Invalid data.",
        [NotFoundTemplates.WithKey] = "{0} '{1}' not found.",
        [NotFoundTemplates.NoKey] = "{0} not found.",
        ["Cliente"] = "Client",
        ["Zona de despacho"] = "Dispatch zone",
    });

    // ------------------------------------------------------------------ captura de la plantilla (A)

    public static IEnumerable<object[]> InterpolatedExceptions()
    {
        var name = "Ana";
        var n = 7;
        yield return new object[] { new ValidationException($"El cliente '{name}' no existe ({n})."), 400, "validation" };
        yield return new object[] { new ConflictException($"El cliente '{name}' no existe ({n})."), 409, "conflict" };
        yield return new object[] { new StatusRuleException($"El cliente '{name}' no existe ({n})."), 422, "status_rule" };
        yield return new object[] { new ForbiddenException($"El cliente '{name}' no existe ({n})."), 403, "forbidden" };
        yield return new object[] { new UnauthorizedException($"El cliente '{name}' no existe ({n})."), 401, "unauthorized" };
        yield return new object[] { new PayloadTooLargeException($"El cliente '{name}' no existe ({n})."), 413, "payload_too_large" };
        yield return new object[] { new UnsupportedMediaException($"El cliente '{name}' no existe ({n})."), 415, "unsupported_media" };
        yield return new object[] { new RateLimitedException($"El cliente '{name}' no existe ({n}).", 30), 429, "rate_limited" };
    }

    [Theory]
    [MemberData(nameof(InterpolatedExceptions))]
    public void Every_exception_captures_the_interpolated_template_and_translates_it(TeikemException ex, int status, string code)
    {
        Assert.Equal("El cliente 'Ana' no existe (7).", ex.Message);   // el texto no cambia
        Assert.Equal("El cliente '{0}' no existe ({1}).", ex.Template);
        Assert.Equal(new[] { "Ana", "7" }, ex.TemplateArgs);
        Assert.Equal(status, ex.StatusCode);
        Assert.Equal(code, ex.Code);
        Assert.Equal("Client 'Ana' does not exist (7).", L.Localize(ex, "en"));
        Assert.Equal("El cliente 'Ana' no existe (7).", L.Localize(ex, "es"));
    }

    [Fact]
    public void The_handler_produces_the_same_text_as_a_normal_interpolated_string()
    {
        var code = "C-9";
        var qty = 1234.5m;
        var count = 3;
        var ex = new ConflictException($"Caja {code,6}|{qty:N2}|{count,-4}|{{literal}}|{(object?)null}|{DateTime.MinValue:yyyy}");
        Assert.Equal($"Caja {code,6}|{qty:N2}|{count,-4}|{{literal}}|{(object?)null}|{DateTime.MinValue:yyyy}", ex.Message);
        Assert.Equal("Caja {0}|{1}|{2}|{{literal}}|{3}|{4}", ex.Template);
        Assert.Equal(new[] { "   C-9", qty.ToString("N2"), "3   ", "", "0001" }, ex.TemplateArgs);
    }

    [Fact]
    public void Literals_and_constants_keep_using_the_string_overload()
    {
        const string constant = "Frase fija.";
        Assert.Null(new ConflictException("Frase fija.").Template);
        Assert.Null(new ConflictException(constant).Template);
        Assert.Null(new ConflictException($"Frase fija.").Template);   // interpolada sin huecos = constante
        Assert.Null(new ConflictException(string.Format(SerieAgotada, 5)).Template);
        Assert.Empty(new ConflictException("x").TemplateArgs);
    }

    [Fact]
    public void A_field_error_built_with_interpolation_translates_title_and_field()
    {
        var sku = "AB-1";
        var ex = new ValidationException("sku", $"El SKU '{sku}' ya existe.");
        Assert.Equal("El SKU 'AB-1' ya existe.", Assert.Single(ex.Errors!["sku"]));
        Assert.Equal("El SKU '{0}' ya existe.", ex.Template);
        var errors = ProblemLocalization.Errors(L, ex, "en")!;
        Assert.Equal("SKU 'AB-1' already exists.", Assert.Single(errors["sku"]));
        Assert.Same(ex.Errors, ProblemLocalization.Errors(L, ex, "es"));
    }

    [Fact]
    public void The_module_disabled_message_is_captured()
    {
        var ex = new ModuleDisabledException("WMS");
        Assert.Equal("El módulo 'WMS' no está habilitado para esta compañía.", ex.Message);
        Assert.Equal("The 'WMS' module is not enabled for this company.", L.Localize(ex, "en"));
    }

    [Fact]
    public void Escaped_braces_in_the_template_round_trip()
    {
        var v = 5;
        var ex = new ValidationException($"Use {{llaves}} con {v}.");
        Assert.Equal("Use {llaves} con 5.", ex.Message);
        Assert.Equal("Use {{llaves}} con {0}.", ex.Template);
        Assert.Equal("Use {braces} with 5.", L.Localize(ex, "en"));
        Assert.Equal("Use {braces} with 5.", L.Localize(ex.Message, "en"));   // también por coincidencia inversa
    }

    // ------------------------------------------------------------------ coincidencia inversa (B) y frases fijas

    [Fact]
    public void A_string_format_with_a_constant_is_translated_by_reverse_matching()
    {
        var ex = new StatusRuleException(string.Format(SerieAgotada, "PKG-77"));
        Assert.Equal("Series PKG-77 exhausted.", L.Localize(ex, "en"));
        Assert.Equal("Box A.b*(c)[1] weighs 3,5 kg.", L.Localize("La caja A.b*(c)[1] pesa 3,5 kg.", "en"));   // valores con caracteres de regex
        Assert.Equal("La caja A pesa 3 kg.", L.Localize("La caja A pesa 3 kg.", "es"));
    }

    [Fact]
    public void A_fixed_phrase_is_translated_exactly()
    {
        Assert.Equal("Fixed phrase.", L.Localize(new ConflictException("Frase fija."), "en"));
        Assert.Equal("Fixed phrase.", L.Localize("Frase fija.", "EN"));
        Assert.Equal("Invalid data.", L.Localize(new ValidationException(new Dictionary<string, string[]> { ["a"] = new[] { "Frase fija." } }), "en"));
    }

    [Fact]
    public void Without_translation_the_spanish_text_is_returned_never_empty()
    {
        Assert.Equal("Algo que nadie tradujo.", L.Localize("Algo que nadie tradujo.", "en"));
        var who = "x";
        var ex = new ConflictException($"Plantilla {who} sin traducción.");
        Assert.Equal("Plantilla x sin traducción.", L.Localize(ex, "en"));
        Assert.Equal(string.Empty, L.Localize(string.Empty, "en"));
        Assert.Equal("Frase fija.", L.Localize("Frase fija.", "fr"));   // otro idioma = español
    }

    // ------------------------------------------------------------------ NotFoundException

    [Fact]
    public void Not_found_translates_the_entity_and_the_template()
    {
        Assert.Equal("Client 'C-1' not found.", L.Localize(new NotFoundException("Cliente", "C-1"), "en"));
        Assert.Equal("Client not found.", L.Localize(new NotFoundException("Cliente"), "en"));
        // femenina: en inglés no hay género; sin la plantilla femenina en el diccionario se usa la masculina
        var zone = new NotFoundException("Zona de despacho", feminine: true);
        Assert.Equal("Zona de despacho no encontrada.", zone.Message);
        Assert.Equal("Dispatch zone not found.", L.Localize(zone, "en"));
        Assert.Equal("Dispatch zone 'Z1' not found.", L.Localize(new NotFoundException("Zona de despacho", "Z1", true), "en"));
        // por coincidencia inversa (texto ya armado), la entidad también se traduce
        Assert.Equal("Client 'C-2' not found.", L.Localize("Cliente 'C-2' no encontrado.", "en"));
        // español intacto
        Assert.Equal("Cliente 'C-1' no encontrado.", L.Localize(new NotFoundException("Cliente", "C-1"), "es"));
    }

    [Fact]
    public void Not_found_with_an_untranslated_entity_stays_entirely_in_spanish()
    {
        Assert.Equal("Bodega fantasma 'B1' no encontrada.", L.Localize(new NotFoundException("Bodega fantasma", "B1", true), "en"));
        Assert.Equal("Bodega fantasma no encontrado.", L.Localize("Bodega fantasma no encontrado.", "en"));
    }

    [Fact]
    public void Not_found_keeps_what_key_and_gender()
    {
        var ex = new NotFoundException("Licencia", 42, feminine: true);
        Assert.Equal("Licencia", ex.What);
        Assert.Equal("42", ex.Key);
        Assert.True(ex.Feminine);
        Assert.Equal("Licencia '42' no encontrada.", ex.Message);
        Assert.Equal("not_found", ex.Code);
    }

    // ------------------------------------------------------------------ diccionario

    [Fact]
    public void Overlapping_templates_are_reported_as_ambiguous()
    {
        var ambiguous = new MessageLocalizer(new Dictionary<string, string>
        {
            ["Hola {0}."] = "Hello {0}.",
            ["Hola {1}."] = "Hi {1}.",
            ["El pedido {0} de {1}."] = "Order {0} of {1}.",
        });
        var found = ambiguous.FindAmbiguities();
        Assert.Contains(found, a => a.Template is "Hola {0}." or "Hola {1}.");
        Assert.DoesNotContain(found, a => a.Template == "El pedido {0} de {1}.");
        Assert.Empty(L.FindAmbiguities());
    }

    [Fact]
    public void The_embedded_dictionary_loads_without_ambiguities_or_conflicting_duplicates()
    {
        var real = new MessageLocalizer();
        Assert.True(real.HasTranslation(ValidationException.InvalidDataMessage));
        Assert.True(real.HasTranslation(ForbiddenException.DefaultMessage));
        Assert.True(real.HasTranslation(UnauthorizedException.DefaultMessage));
        Assert.True(real.HasTranslation(StepUpRequiredException.DefaultMessage));
        Assert.True(real.HasTranslation(DeadlockRules.GenericMessage));
        Assert.True(real.HasTranslation(DeadlockRules.RouteMessage));
        Assert.True(real.HasTranslation(IdempotencyRules.BodyMismatchMessage));
        Assert.True(real.HasTranslation(IdempotencyRules.InFlightMessage));
        Assert.True(real.HasTranslation(ExceptionHandlingMiddleware.InternalErrorMessage));
        Assert.True(real.HasTranslation(ExceptionHandlingMiddleware.PayloadTooLargeMessage));
        Assert.All(NotFoundTemplates.All, t => Assert.True(real.HasTranslation(t)));
        Assert.DoesNotContain(real.Keys, k => k.StartsWith('$'));
        Assert.Empty(real.FindAmbiguities());
        Assert.Empty(real.DuplicateKeys);
        // y la semilla sí traduce mensajes reales armados por ayudantes del dominio
        Assert.Equal("Product SKU-9 is inactive; it does not accept inventory receipts.", real.Localize(InventoryRules.ProductInactiveMessage("SKU-9"), "en"));
        Assert.Equal("The client is inactive; only its history can be viewed.", real.Localize(new ConflictException(ClientQueries.ClientInactiveMessage), "en"));
    }

    /// <summary>El contenedor de servicios arma el traductor con el diccionario incrustado (no con un diccionario vacío).</summary>
    [Fact]
    public void The_service_container_builds_the_localizer_with_the_embedded_dictionary()
    {
        var registered = Microsoft.Extensions.DependencyInjection.ServiceCollectionContainerBuilderExtensions.BuildServiceProvider(
            Microsoft.Extensions.DependencyInjection.ServiceCollectionServiceExtensions.AddSingleton<IMessageLocalizer, MessageLocalizer>(
                new Microsoft.Extensions.DependencyInjection.ServiceCollection()));
        var localizer = (IMessageLocalizer)registered.GetService(typeof(IMessageLocalizer))!;
        Assert.Equal("Invalid data.", localizer.Localize(ValidationException.InvalidDataMessage, "en"));
    }

    // ------------------------------------------------------------------ middleware

    private static DefaultHttpContext Http(string? lang)
    {
        var http = new DefaultHttpContext();
        if (lang is not null) http.Request.Headers.AcceptLanguage = lang;
        http.Response.Body = new MemoryStream();
        return http;
    }

    private static string Body(HttpContext http)
    {
        http.Response.Body.Position = 0;
        return new StreamReader(http.Response.Body, Encoding.UTF8).ReadToEnd();
    }

    [Fact]
    public async Task The_exception_middleware_answers_in_the_request_language_and_keeps_the_code()
    {
        var who = "Ana";
        var thrown = new ValidationException("clientId", $"El cliente '{who}' no existe ({1}).");
        var tenant = new TenantContext();

        var en = Http("en-US,en;q=0.9");
        await new ExceptionHandlingMiddleware(_ => throw thrown, NullLogger<ExceptionHandlingMiddleware>.Instance).InvokeAsync(en, tenant, L);
        using var doc = JsonDocument.Parse(Body(en));
        Assert.Equal(400, en.Response.StatusCode);
        Assert.Equal("Client 'Ana' does not exist (1).", doc.RootElement.GetProperty("title").GetString());
        Assert.Equal("Client 'Ana' does not exist (1).", doc.RootElement.GetProperty("errors").GetProperty("clientId")[0].GetString());
        Assert.Equal("validation", doc.RootElement.GetProperty("code").GetString());

        // en español: exactamente el cuerpo de siempre
        var es = Http("es-MX");
        await new ExceptionHandlingMiddleware(_ => throw thrown, NullLogger<ExceptionHandlingMiddleware>.Instance).InvokeAsync(es, tenant, L);
        var expected = JsonSerializer.Serialize(ExceptionHandlingMiddleware.ProblemBody(thrown, tenant.CorrelationId), new HttpJsonOptions().SerializerOptions);
        Assert.Equal(expected, Body(es));
    }

    [Fact]
    public async Task The_middleware_own_messages_are_translated()
    {
        var tenant = new TenantContext();
        var real = new MessageLocalizer();

        var internalError = Http("en");
        await new ExceptionHandlingMiddleware(_ => throw new InvalidOperationException("x"), NullLogger<ExceptionHandlingMiddleware>.Instance)
            .InvokeAsync(internalError, tenant, real);
        Assert.Contains("\"Internal error.\"", Body(internalError));

        var tooLarge = Http("en");
        await new ExceptionHandlingMiddleware(_ => throw new BadHttpRequestException("big", StatusCodes.Status413PayloadTooLarge), NullLogger<ExceptionHandlingMiddleware>.Instance)
            .InvokeAsync(tooLarge, tenant, real);
        Assert.Contains("The file exceeds the maximum allowed size.", Body(tooLarge));

        var body = JsonSerializer.Serialize(ExceptionHandlingMiddleware.ConcurrentEditBody("/api/v1/orders", Guid.Empty, real, "en"));
        Assert.Contains("Someone else is changing this data at the same time; please try again.", body);
        Assert.Contains(DeadlockRules.Code, body);

        // TenantContextMiddleware ya fijó el idioma: manda TenantContext.Lang
        var fixedLang = Http(null);
        fixedLang.Items[RequestLanguage.ResolvedItem] = true;
        await new ExceptionHandlingMiddleware(_ => throw new ForbiddenException(), NullLogger<ExceptionHandlingMiddleware>.Instance)
            .InvokeAsync(fixedLang, new TenantContext { Lang = "en" }, real);
        Assert.Contains("You do not have permission for this action.", Body(fixedLang));
    }

    [Fact]
    public void A_stored_problem_body_is_translated_and_anything_else_is_left_alone()
    {
        var real = new MessageLocalizer();
        var ex = new ValidationException("dispatchZoneId", DriverRules.ZoneInactiveMessage);
        var stored = JsonSerializer.Serialize(ExceptionHandlingMiddleware.ProblemBody(ex, Guid.Empty), new HttpJsonOptions().SerializerOptions);

        var en = ProblemLocalization.Json(stored, real, "en", new HttpJsonOptions().SerializerOptions);
        using (var doc = JsonDocument.Parse(en))
        {
            Assert.Equal("The dispatch zone is inactive.", doc.RootElement.GetProperty("title").GetString());
            Assert.Equal("The dispatch zone is inactive.", doc.RootElement.GetProperty("errors").GetProperty("dispatchZoneId")[0].GetString());
            Assert.Equal("validation", doc.RootElement.GetProperty("code").GetString());
            Assert.Equal(400, doc.RootElement.GetProperty("status").GetInt32());
        }
        Assert.Same(stored, ProblemLocalization.Json(stored, real, "es"));
        const string notProblem = "{\"title\":\"Datos inválidos.\",\"number\":\"REC-1\"}";
        Assert.Equal(notProblem, ProblemLocalization.Json(notProblem, real, "en"));
        Assert.Equal("no es json", ProblemLocalization.Json("no es json", real, "en"));
        Assert.Equal(string.Empty, ProblemLocalization.Json(null, real, "en"));
    }

    private static (TenantContext Tenant, TeikemDbContext Db, TripTestLookups Lookups) IdemContext()
    {
        var tenant = new TenantContext { TenantId = 1, UserId = 5, IsAuthenticated = true };
        var options = new DbContextOptionsBuilder<TeikemDbContext>()
            .UseInMemoryDatabase("idem-lang-" + Guid.NewGuid(), b => b.EnableNullChecks(false))
            .ConfigureWarnings(w => w.Ignore(InMemoryEventId.TransactionIgnoredWarning))
            .Options;
        var lookups = new TripTestLookups();
        lookups.Load(new[] { new LookupCode { LookupCodeId = 77, Entity = LookupDomains.MessageDirection, InternalCode = MessageDirections.Inbound, LabelJson = "{\"es\":\"Entrada\"}", IsActive = true } });
        return (tenant, new TeikemDbContext(options, tenant), lookups);
    }

    private static DefaultHttpContext IdemRequest(string key, string body, string lang)
    {
        var http = Http(lang);
        http.Request.Method = "POST";
        http.Request.Path = "/api/v1/receipts";
        http.Request.ContentType = "application/json";
        http.Request.Headers[IdempotencyRules.HeaderName] = key;
        http.Request.Body = new MemoryStream(Encoding.UTF8.GetBytes(body));
        return http;
    }

    /// <summary>
    /// Idempotencia con cambio de idioma: la respuesta guardada está en español; la repetición sale en el idioma de la petición
    /// que repite (en → inglés; es → el cuerpo guardado byte por byte), sin volver a ejecutar la operación.
    /// </summary>
    [Theory]
    [InlineData("en", true)]
    [InlineData("es", false)]
    public async Task A_replayed_rejection_follows_the_language_of_the_retry(string lang, bool translated)
    {
        var (tenant, db, lookups) = IdemContext();
        await using var _ = db;
        var real = new MessageLocalizer();
        var jsonOptions = new HttpJsonOptions();
        const string body = "{\"lines\":[]}";
        var stored = JsonSerializer.Serialize(ExceptionHandlingMiddleware.ProblemBody(new ConflictException(ClientQueries.ClientInactiveMessage), Guid.Empty), jsonOptions.SerializerOptions);
        db.IntegrationMessageLogs.Add(new IntegrationMessageLog
        {
            TenantId = 1, UserId = 5, IdempotencyKey = "lang-1", Method = "POST", Endpoint = "/api/v1/receipts", DirectionLookupId = 77,
            RequestHash = IdempotencyRules.ComputeHash("POST", "/api/v1/receipts", Encoding.UTF8.GetBytes(body)),
            ResponseCode = 409, ResponseJson = stored, CreatedAtUtc = DateTime.UtcNow.AddMinutes(-1),
        });
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        var http = IdemRequest("lang-1", body, lang);
        await new IdempotencyMiddleware(_ => throw new InvalidOperationException("no debe ejecutarse"), NullLogger<IdempotencyMiddleware>.Instance)
            .InvokeAsync(http, tenant, db, lookups, Options.Create(jsonOptions), real);

        Assert.Equal(409, http.Response.StatusCode);
        Assert.Equal("true", http.Response.Headers[IdempotencyRules.ReplayedHeader].ToString());
        var written = Body(http);
        if (translated)
        {
            using var doc = JsonDocument.Parse(written);
            Assert.Equal("The client is inactive; only its history can be viewed.", doc.RootElement.GetProperty("title").GetString());
            Assert.Equal("conflict", doc.RootElement.GetProperty("code").GetString());
        }
        else Assert.Equal(stored, written);
    }

    /// <summary>Primera petición con clave en inglés: se envía en inglés (lo que se guarda es el español, para traducir cada repetición).</summary>
    [Fact]
    public async Task The_first_keyed_rejection_is_sent_in_the_request_language()
    {
        var (tenant, db, lookups) = IdemContext();
        await using var _ = db;
        var real = new MessageLocalizer();
        var http = IdemRequest("lang-2", "{}", "en");
        // 401 no se guarda (InMemory no soporta ExecuteUpdate); el cuerpo enviado es lo que se comprueba.
        await new IdempotencyMiddleware(_ => throw new UnauthorizedException(), NullLogger<IdempotencyMiddleware>.Instance)
            .InvokeAsync(http, tenant, db, lookups, Options.Create(new HttpJsonOptions()), real);
        Assert.Equal(401, http.Response.StatusCode);
        Assert.Contains("\"Not authenticated.\"", Body(http));

        var es = IdemRequest("lang-3", "{}", "es");
        await new IdempotencyMiddleware(_ => throw new UnauthorizedException(), NullLogger<IdempotencyMiddleware>.Instance)
            .InvokeAsync(es, tenant, db, lookups, Options.Create(new HttpJsonOptions()), real);
        Assert.Contains("\"No autenticado.\"", Body(es));
    }

    // ------------------------------------------------------------------ validación de modelo de ASP.NET

    [Theory]
    [InlineData("The Name field is required.", "El campo Name es obligatorio.")]
    [InlineData("The JSON value could not be converted to System.Int32. Path: $.qty | LineNumber: 0 | BytePositionInLine: 12.", "El valor del campo 'qty' no tiene el formato esperado.")]
    [InlineData("'x' is an invalid start of a value. Path: $ | LineNumber: 0 | BytePositionInLine: 0.", "El cuerpo de la petición no es un JSON válido.")]
    [InlineData("Falta el cuerpo de la petición.", "Falta el cuerpo de la petición.")]
    [InlineData("", "El valor proporcionado no es válido.")]
    public void Model_errors_built_in_english_by_aspnet_become_known_spanish_phrases(string message, string spanish)
    {
        Assert.Equal(spanish, ModelStateMessages.ToSpanish(new ModelError(message)));
        var english = new MessageLocalizer().Localize(spanish, "en");
        Assert.NotEqual(spanish, english);   // y todas tienen traducción
    }
}
