using System.Globalization;
using System.Runtime.CompilerServices;
using System.Text;

namespace Teikem.Infrastructure.Exceptions;

/// <summary>
/// Mensaje capturado al construir una excepción con una cadena interpolada: el texto final en español (igual que antes), la
/// plantilla con marcadores posicionales ("El cliente '{0}' no existe") y los valores ya formateados. El traductor de mensajes
/// (IMessageLocalizer) busca la plantilla en el diccionario y la vuelve a formatear con los mismos valores.
/// </summary>
public readonly record struct CapturedMessage(string Text, string? Template, string[] Args)
{
    public static CapturedMessage Plain(string text) => new(text, null, Array.Empty<string>());
}

/// <summary>
/// Plan de mensajes bilingües (F1, mecanismo A): manejador de cadenas interpoladas propio. Cuando a una excepción de dominio se le
/// pasa <c>$"…{x}…"</c>, C# elige esta sobrecarga en lugar de la de <c>string</c> (los literales y las constantes siguen yendo
/// a la de <c>string</c>), así que ningún sitio de llamada cambia. Produce el mismo texto que el <c>$""</c> normal (los valores
/// se formatean con la cultura actual) y, además, la plantilla con <c>{0}</c>, <c>{1}</c>… (las llaves literales se escapan) y
/// los valores ya formateados. Los especificadores de formato y alineación se aplican al valor, no quedan en la plantilla.
/// </summary>
[InterpolatedStringHandler]
public ref struct MessageHandler
{
    private readonly StringBuilder _text;
    private readonly StringBuilder _template;
    private readonly List<string> _args;

    public MessageHandler(int literalLength, int formattedCount)
    {
        _text = new StringBuilder(literalLength + formattedCount * 8);
        _template = new StringBuilder(literalLength + formattedCount * 3);
        _args = new List<string>(formattedCount);
    }

    public void AppendLiteral(string value)
    {
        _text.Append(value);
        _template.Append(value.Replace("{", "{{").Replace("}", "}}"));
    }

    public void AppendFormatted<T>(T value) => Add(Format(value, null), 0);
    public void AppendFormatted<T>(T value, string? format) => Add(Format(value, format), 0);
    public void AppendFormatted<T>(T value, int alignment) => Add(Format(value, null), alignment);
    public void AppendFormatted<T>(T value, int alignment, string? format) => Add(Format(value, format), alignment);
    public void AppendFormatted(ReadOnlySpan<char> value, int alignment = 0, string? format = null) => Add(value.ToString(), alignment);

    /// <summary>Texto, plantilla y valores. Se llama una sola vez, en el constructor de la excepción.</summary>
    public readonly CapturedMessage ToCaptured()
        => new(_text.ToString(), _args.Count == 0 ? null : _template.ToString(), _args.ToArray());

    public override readonly string ToString() => _text.ToString();

    private static string Format<T>(T value, string? format) => value switch
    {
        null => string.Empty,
        IFormattable f => f.ToString(format, CultureInfo.CurrentCulture),
        _ => value.ToString() ?? string.Empty,
    };

    private void Add(string value, int alignment)
    {
        if (alignment > 0) value = value.PadLeft(alignment);
        else if (alignment < 0) value = value.PadRight(-alignment);
        _template.Append('{').Append(_args.Count.ToString(CultureInfo.InvariantCulture)).Append('}');
        _args.Add(value);
        _text.Append(value);
    }
}

/// <summary>Excepciones de dominio que el middleware del API traduce a ProblemDetails.</summary>
public abstract class TeikemException : Exception
{
    protected TeikemException(string message, int statusCode, string code) : this(CapturedMessage.Plain(message), statusCode, code) { }

    /// <summary>Mensaje interpolado: guarda la plantilla y los valores para el traductor.</summary>
    protected TeikemException(MessageHandler message, int statusCode, string code) : this(message.ToCaptured(), statusCode, code) { }

    protected TeikemException(CapturedMessage message, int statusCode, string code) : base(message.Text)
    {
        StatusCode = statusCode;
        Code = code;
        Template = message.Template;
        TemplateArgs = message.Args;
    }

    public int StatusCode { get; }
    public string Code { get; }
    public IDictionary<string, string[]>? Errors { get; init; }

    /// <summary>Plantilla en español con {0}, {1}… cuando el mensaje se construyó con una cadena interpolada; null si no.</summary>
    public string? Template { get; }

    /// <summary>Valores ya formateados que van en los marcadores de <see cref="Template"/>.</summary>
    public string[] TemplateArgs { get; }
}

/// <summary>
/// 404 con el mensaje '{what} no encontrado.' (o '{what} '{key}' no encontrado.'). Con feminine = true concuerda en
/// femenino: 'Zona de despacho no encontrada.', 'Licencia no encontrada.' (Lote 4). Las llamadas existentes no cambian.
/// El traductor traduce <see cref="What"/> por separado y usa las plantillas de <see cref="NotFoundTemplates"/> (en inglés
/// el género se ignora).
/// </summary>
public sealed class NotFoundException(string what, object? key = null, bool feminine = false)
    : TeikemException(BuildCaptured(what, key, feminine), 404, "not_found")
{
    /// <summary>Entidad que no se encontró, en español ('Cliente', 'Zona de despacho').</summary>
    public string What { get; } = what;

    /// <summary>Clave buscada, ya formateada como sale en el mensaje; null si el mensaje no la lleva.</summary>
    public string? Key { get; } = FormatKey(key);

    public bool Feminine { get; } = feminine;

    private static string? FormatKey(object? key) => key is null ? null : $"{key}";

    private static CapturedMessage BuildCaptured(string what, object? key, bool feminine)
    {
        var template = NotFoundTemplates.For(key is not null, feminine);
        var args = key is null ? new[] { what } : new[] { what, FormatKey(key)! };
        return new CapturedMessage(string.Format(CultureInfo.InvariantCulture, template, args), template, args);
    }
}

/// <summary>Plantillas en español de <see cref="NotFoundException"/>; son llaves del diccionario de traducción.</summary>
public static class NotFoundTemplates
{
    public const string WithKey = "{0} '{1}' no encontrado.";
    public const string WithKeyFeminine = "{0} '{1}' no encontrada.";
    public const string NoKey = "{0} no encontrado.";
    public const string NoKeyFeminine = "{0} no encontrada.";

    public static readonly IReadOnlyList<string> All = new[] { WithKey, WithKeyFeminine, NoKey, NoKeyFeminine };

    public static string For(bool hasKey, bool feminine)
        => hasKey ? (feminine ? WithKeyFeminine : WithKey) : (feminine ? NoKeyFeminine : NoKey);
}

public sealed class ValidationException : TeikemException
{
    public const string InvalidDataMessage = "Datos inválidos.";

    public ValidationException(string message) : base(message, 400, "validation") { }
    public ValidationException(MessageHandler message) : base(message, 400, "validation") { }
    public ValidationException(string field, string message) : this(field, CapturedMessage.Plain(message)) { }
    public ValidationException(string field, MessageHandler message) : this(field, message.ToCaptured()) { }
    public ValidationException(IDictionary<string, string[]> errors)
        : base(InvalidDataMessage, 400, "validation") { Errors = errors; }

    private ValidationException(string field, CapturedMessage message)
        : base(message, 400, "validation") { Errors = new Dictionary<string, string[]> { [field] = new[] { message.Text } }; }
}

public sealed class ConflictException : TeikemException
{
    public ConflictException(string message) : base(message, 409, "conflict") { }
    public ConflictException(MessageHandler message) : base(message, 409, "conflict") { }
}

/// <summary>413: el cuerpo o archivo supera el máximo permitido.</summary>
public sealed class PayloadTooLargeException : TeikemException
{
    public PayloadTooLargeException(string message) : base(message, 413, "payload_too_large") { }
    public PayloadTooLargeException(MessageHandler message) : base(message, 413, "payload_too_large") { }
}

/// <summary>415: el tipo o formato del archivo no está admitido.</summary>
public sealed class UnsupportedMediaException : TeikemException
{
    public UnsupportedMediaException(string message) : base(message, 415, "unsupported_media") { }
    public UnsupportedMediaException(MessageHandler message) : base(message, 415, "unsupported_media") { }
}

public sealed class ForbiddenException : TeikemException
{
    public const string DefaultMessage = "No tiene permiso para esta acción.";

    public ForbiddenException(string message = DefaultMessage) : base(message, 403, "forbidden") { }
    public ForbiddenException(MessageHandler message) : base(message, 403, "forbidden") { }
}

public sealed class UnauthorizedException : TeikemException
{
    public const string DefaultMessage = "No autenticado.";

    public UnauthorizedException(string message = DefaultMessage) : base(message, 401, "unauthorized") { }
    public UnauthorizedException(MessageHandler message) : base(message, 401, "unauthorized") { }
}

/// <summary>El estatus actual no permite la acción (StatusCapability) o la transición es ilegal.</summary>
public sealed class StatusRuleException : TeikemException
{
    public StatusRuleException(string message) : base(message, 422, "status_rule") { }
    public StatusRuleException(MessageHandler message) : base(message, 422, "status_rule") { }
}

/// <summary>El módulo requerido no está encendido para el tenant (TenantModule).</summary>
public sealed class ModuleDisabledException(string moduleKey)
    : TeikemException($"El módulo '{moduleKey}' no está habilitado para esta compañía.", 403, "module_disabled");

/// <summary>Acción sensible: exige reautenticación reciente (AAL2).</summary>
public sealed class StepUpRequiredException() : TeikemException(DefaultMessage, 403, "aal2_required")
{
    public const string DefaultMessage = "Esta acción requiere reautenticación reciente (AAL2).";
}

/// <summary>Lote 135: 429 (superó el límite de uso de una llave de API); RetryAfterSeconds va en la cabecera Retry-After.</summary>
public sealed class RateLimitedException : TeikemException
{
    public RateLimitedException(string message, int retryAfterSeconds) : base(message, 429, "rate_limited") { RetryAfterSeconds = retryAfterSeconds; }
    public RateLimitedException(MessageHandler message, int retryAfterSeconds) : base(message, 429, "rate_limited") { RetryAfterSeconds = retryAfterSeconds; }

    public int RetryAfterSeconds { get; }
}
