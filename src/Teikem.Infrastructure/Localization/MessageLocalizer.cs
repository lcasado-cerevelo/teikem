using System.Globalization;
using System.Reflection;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Exceptions;

namespace Teikem.Infrastructure.Localization;

/// <summary>
/// Plan de mensajes bilingües (docs/plan-mensajes-bilingues.md, F1) — traductor de los mensajes del servidor al idioma de la
/// pantalla. El español del código es la llave; el inglés vive en <c>Localization/en/*.json</c> (recursos incrustados, un
/// archivo por módulo para que varias personas traduzcan en paralelo sin chocar; formato
/// <c>{ "plantilla en español con {0}": "plantilla en inglés con {0}" }</c>; una llave que empieza con <c>$</c> es un
/// comentario y un valor vacío cuenta como pendiente).
/// <para><b>Decisión del spike (sección 3.2): se implementan A y B.</b></para>
/// <list type="bullet">
/// <item><b>A — captura en la construcción.</b> Las excepciones de dominio tienen una sobrecarga con <see cref="MessageHandler"/>
/// (un <c>[InterpolatedStringHandler]</c> propio) además de la de <c>string</c>. El spike confirmó que C# elige el manejador cuando
/// el argumento es <c>$"…{x}…"</c> (también en los constructores con campo y en métodos async sin <c>await</c> dentro de la
/// cadena) y la de <c>string</c> con literales y constantes, así que ningún sitio de llamada cambia; la excepción guarda la
/// plantilla <c>"El cliente '{0}' no existe ({1})"</c> y los valores. El traductor busca la plantilla y la vuelve a formatear.</item>
/// <item><b>B — coincidencia inversa.</b> A no sirve para <c>string.Format(CONSTANTE, x)</c> ni para los ayudantes
/// <c>Rules.Xxx(...)</c> que devuelven el texto ya armado (≈1,331 de los 3,402 sitios). Para esos, cada llave con marcadores se
/// compila (una vez, al cargar) a una expresión regular anclada <c>^…(.+?)…$</c> con los literales escapados; se prueban de la
/// más específica (más literales, más larga) a la menos y, si el texto encaja, los valores capturados se insertan en la
/// plantilla en inglés. Una prueba vigila que no haya dos plantillas que se pisen (<see cref="FindAmbiguities"/>).</item>
/// </list>
/// Por eso el traductor trabaja sobre el texto final en español: la respuesta que IdempotencyMiddleware guarda para repetir una
/// petición se guarda en español y se traduce al devolverla, con el idioma de la petición que la repite.
/// <para>Orden al localizar (idioma 'en'; cualquier otro = español sin tocar): (1) frase exacta; (2) plantilla capturada por el
/// manejador; (3) coincidencia inversa; (4) sin traducción = el español tal cual, nunca error ni vacío. NotFoundException
/// traduce la entidad por separado ("Cliente" → "Client") y usa las plantillas de <see cref="NotFoundTemplates"/>; si la entidad no
/// tiene traducción se deja todo en español (nunca medio y medio).</para>
/// </summary>
public sealed class MessageLocalizer : IMessageLocalizer
{
    public const string English = "en";
    private const string ResourcePrefix = "Teikem.Infrastructure.Localization.en.";
    private static readonly TimeSpan RegexTimeout = TimeSpan.FromMilliseconds(200);

    /// <summary>Plantillas cuyo marcador {0} es una entidad que también se traduce (las de NotFoundException).</summary>
    private static readonly HashSet<string> EntitySlotTemplates = new(NotFoundTemplates.All, StringComparer.Ordinal);

    private readonly Dictionary<string, string> _en;
    private readonly ReversePattern[] _patterns;

    /// <summary>Carga todos los <c>Localization/en/*.json</c> incrustados en este ensamblado.</summary>
    public MessageLocalizer() : this(LoadEmbedded(out var duplicates)) => DuplicateKeys = duplicates;

    /// <summary>
    /// Diccionario explícito (pruebas). Es un IReadOnlyDictionary a propósito: el contenedor de servicios resuelve cualquier
    /// IEnumerable&lt;T&gt; como colección vacía y elegiría este constructor (traductor sin diccionario) en vez del de los recursos.
    /// </summary>
    public MessageLocalizer(IReadOnlyDictionary<string, string> entries)
    {
        _en = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var (key, value) in entries)
            if (!string.IsNullOrWhiteSpace(key) && !string.IsNullOrWhiteSpace(value)) _en[key] = value;
        _patterns = _en.Keys.Select(ReversePattern.TryCreate).OfType<ReversePattern>()
            .OrderByDescending(p => p.LiteralLength).ThenByDescending(p => p.Template.Length).ThenBy(p => p.Template, StringComparer.Ordinal)
            .ToArray();
    }

    /// <summary>Llaves repetidas con distinta traducción entre archivos (gana la última); la prueba de ambigüedad las reporta.</summary>
    public IReadOnlyList<string> DuplicateKeys { get; } = Array.Empty<string>();

    public IReadOnlyCollection<string> Keys => _en.Keys;

    public bool HasTranslation(string template) => _en.ContainsKey(template);

    public static bool IsEnglish(string? lang) => string.Equals(lang, English, StringComparison.OrdinalIgnoreCase);

    public string Localize(string message, string lang)
    {
        if (!IsEnglish(lang) || string.IsNullOrEmpty(message)) return message;
        if (_en.TryGetValue(message, out var exact)) return exact;
        return ReverseMatch(message) ?? message;
    }

    public string Localize(TeikemException ex, string lang)
    {
        var message = ex.Message;
        if (!IsEnglish(lang) || string.IsNullOrEmpty(message)) return message;
        if (_en.TryGetValue(message, out var exact)) return exact;
        if (ex is NotFoundException notFound) return LocalizeNotFound(notFound) ?? message;
        if (ex.Template is { } template && _en.TryGetValue(template, out var enTemplate) && TryFormat(enTemplate, ex.TemplateArgs, out var formatted))
            return formatted;
        return ReverseMatch(message) ?? message;
    }

    /// <summary>
    /// Plantillas que una frase de otra plantilla haría casar primero (se traduciría con la equivocada). Para cada llave con
    /// marcadores se arma una frase de muestra y se busca qué plantilla la toma; si no es ella misma, se reporta el par.
    /// </summary>
    public IReadOnlyList<(string Template, string ShadowedBy)> FindAmbiguities()
    {
        var result = new List<(string, string)>();
        foreach (var pattern in _patterns)
        {
            var sample = pattern.Sample();
            var first = _patterns.FirstOrDefault(p => p.Match(sample) is not null);
            if (first is not null && !ReferenceEquals(first, pattern)) result.Add((pattern.Template, first.Template));
        }
        return result;
    }

    private string? LocalizeNotFound(NotFoundException ex)
    {
        var what = Localize(ex.What, English);
        if (string.Equals(what, ex.What, StringComparison.Ordinal) && !_en.ContainsKey(ex.What)) return null;   // entidad sin traducción: todo en español
        var template = NotFoundTemplates.For(ex.Key is not null, ex.Feminine);
        // En inglés no hay género: si falta la femenina se usa la masculina.
        if (!_en.TryGetValue(template, out var enTemplate) && !_en.TryGetValue(NotFoundTemplates.For(ex.Key is not null, false), out enTemplate)) return null;
        var args = ex.Key is null ? new[] { what } : new[] { what, ex.Key };
        return TryFormat(enTemplate, args, out var formatted) ? formatted : null;
    }

    private string? ReverseMatch(string text)
    {
        foreach (var pattern in _patterns)
        {
            var args = pattern.Match(text);
            if (args is null) continue;
            if (EntitySlotTemplates.Contains(pattern.Template))
            {
                // {0} es la entidad: solo sirve si también tiene traducción (si no, saldría medio en español).
                if (args.Length == 0 || !_en.TryGetValue(args[0], out var entity)) continue;
                args = (string[])args.Clone();
                args[0] = entity;
            }
            if (TryFormat(_en[pattern.Template], args, out var formatted)) return formatted;
        }
        return null;
    }

    private static bool TryFormat(string template, string[] args, out string formatted)
    {
        try
        {
            formatted = string.Format(CultureInfo.InvariantCulture, template, args);
            return true;
        }
        catch (FormatException)
        {
            formatted = string.Empty;
            return false;
        }
    }

    private static Dictionary<string, string> LoadEmbedded(out IReadOnlyList<string> duplicates)
    {
        var assembly = typeof(MessageLocalizer).Assembly;
        var result = new Dictionary<string, string>(StringComparer.Ordinal);
        var dups = new List<string>();
        foreach (var name in assembly.GetManifestResourceNames()
                     .Where(n => n.StartsWith(ResourcePrefix, StringComparison.Ordinal) && n.EndsWith(".json", StringComparison.OrdinalIgnoreCase))
                     .OrderBy(n => n, StringComparer.Ordinal))
        {
            using var stream = assembly.GetManifestResourceStream(name)!;
            using var doc = JsonDocument.Parse(stream, new JsonDocumentOptions { AllowTrailingCommas = true, CommentHandling = JsonCommentHandling.Skip });
            foreach (var prop in doc.RootElement.EnumerateObject())
            {
                if (prop.Name.StartsWith('$') || prop.Value.ValueKind != JsonValueKind.String) continue;
                var value = prop.Value.GetString();
                if (string.IsNullOrWhiteSpace(value)) continue;
                if (result.TryGetValue(prop.Name, out var previous) && !string.Equals(previous, value, StringComparison.Ordinal))
                    dups.Add($"{prop.Name} ({name[ResourcePrefix.Length..]})");
                result[prop.Name] = value;
            }
        }
        duplicates = dups;
        return result;
    }

    /// <summary>Una llave con marcadores compilada a expresión regular anclada (coincidencia inversa).</summary>
    private sealed class ReversePattern
    {
        private readonly Regex _regex;
        private readonly string _prefix;
        private readonly string _suffix;
        private readonly int[] _indexes;
        private readonly int _argCount;
        private readonly List<(string? Literal, int Index)> _segments;

        private ReversePattern(string template, List<(string? Literal, int Index)> segments)
        {
            Template = template;
            _segments = segments;
            LiteralLength = segments.Where(s => s.Literal is not null).Sum(s => s.Literal!.Length);
            _prefix = segments[0].Literal ?? string.Empty;
            _suffix = segments[^1].Literal ?? string.Empty;
            _indexes = segments.Where(s => s.Literal is null).Select(s => s.Index).Distinct().ToArray();
            _argCount = _indexes.Max() + 1;
            var sb = new StringBuilder(@"\A");
            var seen = new HashSet<int>();
            foreach (var (literal, index) in segments)
            {
                if (literal is not null) sb.Append(Regex.Escape(literal));
                else if (seen.Add(index)) sb.Append("(?<a").Append(index).Append(">.+?)");
                else sb.Append(@"\k<a").Append(index).Append('>');
            }
            sb.Append(@"\z");
            _regex = new Regex(sb.ToString(), RegexOptions.Singleline | RegexOptions.CultureInvariant, RegexTimeout);
        }

        public string Template { get; }
        public int LiteralLength { get; }

        /// <summary>null si la llave no tiene marcadores (va por frase exacta) o no tiene ningún literal (casaría con todo).</summary>
        public static ReversePattern? TryCreate(string template)
        {
            var segments = Parse(template);
            if (segments is null || !segments.Any(s => s.Literal is null) || !segments.Any(s => s.Literal is { Length: > 0 })) return null;
            return new ReversePattern(template, segments);
        }

        public string[]? Match(string text)
        {
            if (!text.StartsWith(_prefix, StringComparison.Ordinal) || !text.EndsWith(_suffix, StringComparison.Ordinal)) return null;
            Match m;
            try { m = _regex.Match(text); }
            catch (RegexMatchTimeoutException) { return null; }
            if (!m.Success) return null;
            var args = new string[_argCount];
            for (var i = 0; i < args.Length; i++) args[i] = string.Empty;
            foreach (var index in _indexes) args[index] = m.Groups["a" + index.ToString(CultureInfo.InvariantCulture)].Value;
            return args;
        }

        /// <summary>Frase de muestra de la plantilla con valores que no aparecen en los textos reales.</summary>
        public string Sample()
        {
            var sb = new StringBuilder();
            foreach (var (literal, index) in _segments) sb.Append(literal ?? $"⟦{index}⟧");
            return sb.ToString();
        }

        /// <summary>Divide la plantilla en literales (con las llaves dobles ya resueltas) y marcadores {n}, {n,a} o {n:f}.</summary>
        private static List<(string? Literal, int Index)>? Parse(string template)
        {
            var segments = new List<(string? Literal, int Index)>();
            var literal = new StringBuilder();
            for (var i = 0; i < template.Length; i++)
            {
                var c = template[i];
                if (c == '{' && i + 1 < template.Length && template[i + 1] == '{') { literal.Append('{'); i++; continue; }
                if (c == '}' && i + 1 < template.Length && template[i + 1] == '}') { literal.Append('}'); i++; continue; }
                if (c == '{')
                {
                    var close = template.IndexOf('}', i + 1);
                    if (close < 0) return null;
                    var inner = template.AsSpan(i + 1, close - i - 1);
                    var cut = inner.IndexOfAny(',', ':');
                    if (!int.TryParse(cut < 0 ? inner : inner[..cut], NumberStyles.None, CultureInfo.InvariantCulture, out var index)) return null;
                    if (literal.Length > 0) { segments.Add((literal.ToString(), -1)); literal.Clear(); }
                    segments.Add((null, index));
                    i = close;
                    continue;
                }
                literal.Append(c);
            }
            if (literal.Length > 0) segments.Add((literal.ToString(), -1));
            return segments.Count == 0 ? null : segments;
        }
    }
}
