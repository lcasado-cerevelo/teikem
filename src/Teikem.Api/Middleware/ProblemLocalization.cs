using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Authorization.Policy;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Localization;

namespace Teikem.Api.Middleware;

/// <summary>
/// Plan de mensajes bilingües (F1): idioma de la petición. Lo fija TenantContextMiddleware (X-Lang, ?lang= o Accept-Language)
/// en TenantContext.Lang; lo que responde antes de ese middleware (limitador de intentos, excepciones tempranas) lo calcula igual
/// desde la petición.
/// </summary>
public static class RequestLanguage
{
    /// <summary>Marca en HttpContext.Items de que TenantContextMiddleware ya fijó TenantContext.Lang.</summary>
    public const string ResolvedItem = "teikem.lang.resolved";

    public static string Resolve(HttpContext http, ITenantContext? tenant = null)
        => tenant is not null && http.Items.ContainsKey(ResolvedItem) ? tenant.Lang : TenantContextMiddleware.ResolveLang(http);
}

/// <summary>
/// Plan de mensajes bilingües (F1): traducción de las respuestas de error (ProblemDetails). Se traduce el 'title' y cada valor de
/// 'errors'; 'code' no cambia nunca (contrato con la web y las integraciones). Sin traductor o en español, el texto queda igual.
/// </summary>
public static class ProblemLocalization
{
    public static IMessageLocalizer? LocalizerOf(HttpContext http, IMessageLocalizer? given = null)
        => given ?? http.RequestServices?.GetService<IMessageLocalizer>();

    public static string Text(IMessageLocalizer? localizer, string message, string lang)
        => localizer is null ? message : localizer.Localize(message, lang);

    public static string Title(IMessageLocalizer? localizer, TeikemException ex, string lang)
        => localizer is null ? ex.Message : localizer.Localize(ex, lang);

    /// <summary>Errores por campo traducidos; el valor igual al mensaje de la excepción usa su plantilla capturada.</summary>
    public static IDictionary<string, string[]>? Errors(IMessageLocalizer? localizer, TeikemException ex, string lang)
    {
        if (ex.Errors is null || localizer is null || !MessageLocalizer.IsEnglish(lang)) return ex.Errors;
        var title = localizer.Localize(ex, lang);
        var result = new Dictionary<string, string[]>(ex.Errors.Count);
        foreach (var (field, messages) in ex.Errors)
            result[field] = messages is null ? Array.Empty<string>() : messages
                .Select(m => string.Equals(m, ex.Message, StringComparison.Ordinal) ? title : localizer.Localize(m ?? string.Empty, lang)).ToArray();
        return result;
    }

    /// <summary>
    /// Traduce un ProblemDetails ya serializado (la respuesta que IdempotencyMiddleware guardó en español): 'title' y los valores
    /// de 'errors'. Si el idioma no es inglés o el cuerpo no es un ProblemDetails (type + title + status), se devuelve igual.
    /// </summary>
    public static string Json(string? json, IMessageLocalizer? localizer, string lang, JsonSerializerOptions? options = null)
    {
        if (string.IsNullOrEmpty(json) || localizer is null || !MessageLocalizer.IsEnglish(lang)) return json ?? string.Empty;
        JsonNode? node;
        try { node = JsonNode.Parse(json); }
        catch (JsonException) { return json; }
        if (node is not JsonObject obj) return json;
        var titleKey = FindKey(obj, "title");
        if (FindKey(obj, "type") is null || FindKey(obj, "status") is null || titleKey is null) return json;
        if (obj[titleKey] is not JsonValue titleValue || !titleValue.TryGetValue<string>(out var title)) return json;
        obj[titleKey] = localizer.Localize(title, lang);
        if (FindKey(obj, "errors") is { } errorsKey && obj[errorsKey] is JsonObject errors)
        {
            foreach (var field in errors.Select(p => p.Key).ToList())
            {
                if (errors[field] is not JsonArray messages) continue;
                var translated = new JsonArray();
                foreach (var item in messages)
                    translated.Add(item is JsonValue v && v.TryGetValue<string>(out var text) ? JsonValue.Create(localizer.Localize(text, lang)) : item?.DeepClone());
                errors[field] = translated;
            }
        }
        return obj.ToJsonString(options);
    }

    private static string? FindKey(JsonObject obj, string name)
        => obj.Select(p => p.Key).FirstOrDefault(k => string.Equals(k, name, StringComparison.OrdinalIgnoreCase));

    /// <summary>Respuesta ProblemDetails con el formato de siempre y el título traducido (middleware propios).</summary>
    public static Task WriteAsync(HttpContext http, int status, string code, string spanishTitle, Guid correlationId, IMessageLocalizer? localizer, string lang)
    {
        http.Response.StatusCode = status;
        return http.Response.WriteAsJsonAsync(new
        {
            type = "https://teikem.app/errors/" + code, title = Text(localizer, spanishTitle, lang), status, code, correlationId,
        });
    }
}

/// <summary>
/// Plan de mensajes bilingües (F1): los 401/403 de la autorización ([Authorize], [RequirePermission], políticas) salían sin
/// cuerpo; ahora llevan el ProblemDetails de siempre ('No autenticado.' / 'No tiene permiso para esta acción.', code
/// 'unauthorized' / 'forbidden') traducido al idioma de la petición. El reto y la prohibición los sigue haciendo el manejador
/// de .NET (estatus y cabecera WWW-Authenticate), aquí solo se agrega el cuerpo.
/// </summary>
public sealed class ProblemAuthorizationResultHandler : IAuthorizationMiddlewareResultHandler
{
    private readonly AuthorizationMiddlewareResultHandler _default = new();

    public async Task HandleAsync(RequestDelegate next, HttpContext context, AuthorizationPolicy policy, PolicyAuthorizationResult authorizeResult)
    {
        await _default.HandleAsync(next, context, policy, authorizeResult);
        if (authorizeResult.Succeeded || context.Response.HasStarted) return;
        var status = context.Response.StatusCode;
        if (status != StatusCodes.Status401Unauthorized && status != StatusCodes.Status403Forbidden) return;
        var tenant = context.RequestServices.GetService<ITenantContext>();
        var lang = RequestLanguage.Resolve(context, tenant);
        var (code, title) = status == StatusCodes.Status401Unauthorized
            ? ("unauthorized", UnauthorizedException.DefaultMessage)
            : ("forbidden", ForbiddenException.DefaultMessage);
        await ProblemLocalization.WriteAsync(context, status, code, title, tenant?.CorrelationId ?? Guid.Empty, ProblemLocalization.LocalizerOf(context), lang);
    }
}

/// <summary>
/// Plan de mensajes bilingües (F1): el 400 automático de validación de modelo ([ApiController]) sale con el formato de los
/// errores del API (title 'Datos inválidos.', code 'validation', errors por campo) y en el idioma de la petición. Los mensajes
/// del enlace de modelo se fijan en español (son llaves del traductor) y los pocos que .NET arma en inglés (campo obligatorio,
/// JSON ilegible) se pasan a una frase en español conocida antes de traducir.
/// </summary>
public static class ModelStateMessages
{
    private static readonly Regex Required = new(@"\AThe (.+) field is required\.\z", RegexOptions.CultureInvariant | RegexOptions.Singleline, TimeSpan.FromMilliseconds(100));
    private static readonly Regex JsonConvert = new(@"\AThe JSON value could not be converted to .+?\. Path: (\S+)", RegexOptions.CultureInvariant | RegexOptions.Singleline, TimeSpan.FromMilliseconds(100));

    public static IMvcBuilder AddTeikemProblemResponses(this IMvcBuilder mvc)
    {
        mvc.Services.Configure<MvcOptions>(o =>
        {
            var p = o.ModelBindingMessageProvider;
            p.SetMissingBindRequiredValueAccessor(name => $"Falta un valor para la propiedad '{name}'.");
            p.SetMissingKeyOrValueAccessor(() => "Se requiere un valor.");
            p.SetMissingRequestBodyRequiredValueAccessor(() => "Falta el cuerpo de la petición.");
            p.SetValueMustNotBeNullAccessor(value => $"El valor '{value}' no es válido.");
            p.SetAttemptedValueIsInvalidAccessor((value, name) => $"El valor '{value}' no es válido para {name}.");
            p.SetNonPropertyAttemptedValueIsInvalidAccessor(value => $"El valor '{value}' no es válido.");
            p.SetUnknownValueIsInvalidAccessor(name => $"El valor proporcionado no es válido para {name}.");
            p.SetNonPropertyUnknownValueIsInvalidAccessor(() => "El valor proporcionado no es válido.");
            p.SetValueIsInvalidAccessor(value => $"El valor '{value}' no es válido.");
            p.SetValueMustBeANumberAccessor(name => $"El campo {name} debe ser un número.");
            p.SetNonPropertyValueMustBeANumberAccessor(() => "El campo debe ser un número.");
        });
        mvc.ConfigureApiBehaviorOptions(o => o.InvalidModelStateResponseFactory = BuildResponse);
        return mvc;
    }

    /// <summary>Respuesta del 400 automático: mismo formato que ValidationException, traducida.</summary>
    public static IActionResult BuildResponse(ActionContext context)
    {
        var http = context.HttpContext;
        var tenant = http.RequestServices?.GetService<ITenantContext>();
        var localizer = ProblemLocalization.LocalizerOf(http);
        var lang = RequestLanguage.Resolve(http, tenant);
        var errors = new Dictionary<string, string[]>();
        foreach (var (key, entry) in context.ModelState)
        {
            if (entry.Errors.Count == 0) continue;
            errors[key] = entry.Errors.Select(e => ProblemLocalization.Text(localizer, ToSpanish(e), lang)).Distinct().ToArray();
        }
        var body = new
        {
            type = "https://teikem.app/errors/validation", title = ProblemLocalization.Text(localizer, ValidationException.InvalidDataMessage, lang),
            status = StatusCodes.Status400BadRequest, code = "validation", errors, correlationId = tenant?.CorrelationId ?? Guid.Empty,
        };
        var result = new ObjectResult(body) { StatusCode = StatusCodes.Status400BadRequest };
        result.ContentTypes.Add("application/problem+json");
        return result;
    }

    /// <summary>Mensaje de un error de modelo en español (los que .NET arma en inglés se pasan a una frase conocida).</summary>
    public static string ToSpanish(ModelError error)
    {
        var message = string.IsNullOrWhiteSpace(error.ErrorMessage) ? error.Exception?.Message : error.ErrorMessage;
        if (string.IsNullOrWhiteSpace(message)) return "El valor proporcionado no es válido.";
        try
        {
            var required = Required.Match(message);
            if (required.Success) return $"El campo {required.Groups[1].Value} es obligatorio.";
            var convert = JsonConvert.Match(message);
            if (convert.Success) return $"El valor del campo '{FieldOf(convert.Groups[1].Value)}' no tiene el formato esperado.";
        }
        catch (RegexMatchTimeoutException) { return message; }
        if (message.Contains(" Path: $", StringComparison.Ordinal) || message.Contains("JSON", StringComparison.Ordinal))
            return "El cuerpo de la petición no es un JSON válido.";
        return message;
    }

    private static string FieldOf(string path)
    {
        var p = path.TrimEnd('.', ' ', '|');
        return p.StartsWith("$.", StringComparison.Ordinal) ? p[2..] : p;
    }
}
