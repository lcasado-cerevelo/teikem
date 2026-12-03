using System.Globalization;
using System.Text;
using Teikem.Domain.Clients;

namespace Teikem.Domain.Numbering;

/// <summary>
/// Lote 250 (Lote A del plan de numeración de los documentos de la compañía) — patrones con comodines. Lógica pura, sin BD.
/// Sintaxis: <c>#</c> = un dígito del consecutivo (relleno con ceros, nunca se trunca: los dígitos que no caben se anteponen al primer
/// <c>#</c>, igual que <see cref="NumberFormat.Resolve"/>); <c>@</c> = letra de serie; letras, dígitos y <c>- _ / .</c> se copian; y los
/// comodines van ENTRE LLAVES y distinguen mayúsculas: <c>{yyyy}</c> <c>{yy}</c> <c>{MM}</c> <c>{dd}</c> <c>{HH}</c> <c>{mm}</c> <c>{ss}</c>
/// (momento de creación en la zona de la compañía), <c>{client}</c> (Client.Code) y <c>{consignee}</c> (Location.Code; opcional).
/// Un patrón sin llaves se dibuja EXACTAMENTE como con <see cref="NumberFormat.Resolve"/>. Si <c>{client}</c> o <c>{consignee}</c> quedan
/// vacíos, el separador sobrante se junta (<c>ORD-AXIS--001</c> sale <c>ORD-AXIS-001</c>).
/// </summary>
public static class NumberTemplate
{
    /// <summary>Máximo del número YA RESUELTO (las columnas de número miden NVARCHAR(40)).</summary>
    public const int MaxResolvedLength = NumberFormat.MaxLength;

    /// <summary>Máximo del patrón tal como se escribe (con las llaves). Cada comodín de fecha mide el doble escrito que resuelto, así que un patrón que resuelve a 40 cabe en 80.</summary>
    public const int MaxPatternLength = 80;

    /// <summary>Largo del peor caso que se prueba al guardar: código de cliente de 10 caracteres (Client.Code) y de consignatario de 20.</summary>
    public const int WorstClientLength = 10;
    public const int WorstConsigneeLength = 20;

    public static class Wildcards
    {
        public const string Year4 = "yyyy";
        public const string Year2 = "yy";
        public const string Month = "MM";
        public const string Day = "dd";
        public const string Hour = "HH";
        public const string Minute = "mm";
        public const string Second = "ss";
        public const string Client = "client";
        public const string Consignee = "consignee";

        /// <summary>Los comodines admitidos, en el orden en que se listan en el mensaje de error.</summary>
        public static readonly IReadOnlyList<string> All = [Year4, Year2, Month, Day, Hour, Minute, Second, Client, Consignee];

        public static bool IsKnown(string name) => All.Contains(name, StringComparer.Ordinal);
    }

    // ---------------------------------------------------------------- mensajes (400 salvo que se diga)

    public const string UnclosedBraceMessage = "Falta cerrar una llave del patrón.";
    public const string KnownWildcardList = "{yyyy}, {yy}, {MM}, {dd}, {HH}, {mm}, {ss}, {client} o {consignee}";
    public static string UnknownWildcardMessage(string name) => $"El comodín {{{name}}} no existe. Use {KnownWildcardList}.";
    public static string TooLongMessage(int length, string resolved) => $"Con ese patrón el número queda de {length} caracteres (resuelto: {resolved}); el máximo es {MaxResolvedLength}.";
    public static string ClientNotAllowedMessage(string documentName) => $"El documento «{documentName}» no tiene cliente; no puede llevar {{client}}.";
    public static string ConsigneeNotAllowedMessage(string documentName) => $"El documento «{documentName}» no tiene consignatario; no puede llevar {{consignee}}.";
    /// <summary>422 al crear un documento: el número resuelto pasa de 40 por un código de consignatario (o de cliente) muy largo.</summary>
    public const string ResolvedTooLongMessage = "El número resultante pasa de 40 caracteres; acorte el código del consignatario.";

    private const string Separators = "-_/.";

    // ---------------------------------------------------------------- análisis

    public enum TokenKind { Literal, Digit, Letter, Wildcard }

    /// <summary>Un trozo del patrón: un literal (un carácter), un '#', una '@' o un comodín (Text = su nombre sin llaves).</summary>
    public readonly record struct Token(TokenKind Kind, string Text);

    /// <summary>Resultado del análisis: los trozos o el mensaje de error (en español, el exacto del plan).</summary>
    /// <summary>Lote 252: <paramref name="UnknownWildcard"/> = el nombre del comodín desconocido (si ese fue el error), para dar la lista correcta según quién valida.</summary>
    public sealed record ParseResult(IReadOnlyList<Token> Tokens, string? Error, string? UnknownWildcard = null)
    {
        public bool Ok => Error is null;
        public bool Uses(string wildcard) => Tokens.Any(t => t.Kind == TokenKind.Wildcard && t.Text == wildcard);
        public bool UsesClient => Uses(Wildcards.Client);
        public bool UsesConsignee => Uses(Wildcards.Consignee);
        public bool UsesYear => Uses(Wildcards.Year4) || Uses(Wildcards.Year2);
        public int DigitSlots => Tokens.Count(t => t.Kind == TokenKind.Digit);
    }

    /// <summary>
    /// Analiza el patrón. Errores, en este orden: vacío; carácter no permitido (fuera de llaves); llave sin cerrar; comodín desconocido;
    /// sin '#'. Los mensajes de vacío, carácter y '#' son los de siempre de <see cref="NumberFormat.Validate"/>.
    /// </summary>
    public static ParseResult Parse(string? pattern)
    {
        if (string.IsNullOrWhiteSpace(pattern)) return new([], "El patrón es obligatorio.");
        var tokens = new List<Token>(pattern.Length);
        for (var i = 0; i < pattern.Length; i++)
        {
            var ch = pattern[i];
            if (ch == '{')
            {
                var close = pattern.IndexOf('}', i + 1);
                if (close < 0) return new(tokens, UnclosedBraceMessage);
                var name = pattern.Substring(i + 1, close - i - 1);
                if (!Wildcards.IsKnown(name)) return new(tokens, UnknownWildcardMessage(name), name);
                tokens.Add(new Token(TokenKind.Wildcard, name));
                i = close;
                continue;
            }
            if (ch == NumberFormat.DigitPlaceholder) { tokens.Add(new Token(TokenKind.Digit, "#")); continue; }
            if (ch == NumberFormat.LetterPlaceholder) { tokens.Add(new Token(TokenKind.Letter, "@")); continue; }
            if ((char.IsLetterOrDigit(ch) && ch < 128) || Separators.Contains(ch)) { tokens.Add(new Token(TokenKind.Literal, ch.ToString())); continue; }
            return new(tokens, $"Carácter no permitido en el patrón: '{ch}'. Use letras, dígitos y - _ / . # @.");
        }
        if (!tokens.Any(t => t.Kind == TokenKind.Digit)) return new(tokens, "El patrón debe incluir al menos un '#' para el consecutivo.");
        return new(tokens, null);
    }

    // ---------------------------------------------------------------- dibujo

    /// <summary>
    /// Lo que llena los comodines: el momento LOCAL (ya convertido a la zona de la compañía) y los códigos del cliente y del consignatario
    /// tal como estén al crear el documento (vacíos o nulos = el comodín queda vacío).
    /// </summary>
    public sealed record Values(DateTime LocalMoment, string? ClientCode = null, string? ConsigneeCode = null);

    /// <summary>Dibuja el patrón con el consecutivo n. Lanza ArgumentException si el patrón no es válido (debe validarse antes de guardarlo).</summary>
    public static string Render(string pattern, long n, Values values, char letter = 'A')
    {
        var parsed = Parse(pattern);
        if (!parsed.Ok) throw new ArgumentException(parsed.Error, nameof(pattern));
        return Render(parsed.Tokens, n, values, letter);
    }

    /// <summary>Dibuja trozos ya analizados (mismo relleno y desborde que NumberFormat.Resolve; separadores juntados alrededor de un código vacío).</summary>
    public static string Render(IReadOnlyList<Token> tokens, long n, Values values, char letter = 'A')
    {
        ArgumentNullException.ThrowIfNull(tokens);
        ArgumentNullException.ThrowIfNull(values);
        if (n < 0) throw new ArgumentOutOfRangeException(nameof(n), "El consecutivo no puede ser negativo.");
        var slots = tokens.Count(t => t.Kind == TokenKind.Digit);
        var digits = slots == 0 ? string.Empty : n.ToString(CultureInfo.InvariantCulture).PadLeft(slots, '0');
        var overflow = digits.Length - slots;   // dígitos que no caben: van antes del primer '#'
        var next = 0;
        var sb = new StringBuilder(64);
        var skipSeparator = false;   // el separador que sigue a un código vacío se salta si ya hay uno antes (o si no hay nada antes)
        for (var i = 0; i < tokens.Count; i++)
        {
            var t = tokens[i];
            switch (t.Kind)
            {
                case TokenKind.Digit:
                    if (overflow > 0) { sb.Append(digits, 0, overflow); next = overflow; overflow = 0; }
                    sb.Append(digits[next++]);
                    skipSeparator = false;
                    break;
                case TokenKind.Letter:
                    sb.Append(letter);
                    skipSeparator = false;
                    break;
                case TokenKind.Literal:
                    if (skipSeparator && Separators.Contains(t.Text[0])) { skipSeparator = false; break; }
                    sb.Append(t.Text);
                    skipSeparator = false;
                    break;
                case TokenKind.Wildcard:
                    var value = WildcardValue(t.Text, values);
                    if (value.Length > 0) { sb.Append(value); skipSeparator = false; break; }
                    // código vacío: si lo de antes es un separador (o no hay nada antes) se salta el separador que sigue;
                    // si es el último trozo (o solo siguen más comodines vacíos), se quita el separador que quedó colgando.
                    var before = sb.Length == 0 || Separators.Contains(sb[^1]);
                    if (before) skipSeparator = true;
                    if (IsTailEmpty(tokens, i + 1, values) && sb.Length > 0 && Separators.Contains(sb[^1])) sb.Length--;
                    break;
            }
        }
        return sb.ToString();
    }

    /// <summary>¿Todo lo que sigue a partir de <paramref name="from"/> son separadores o códigos vacíos? (entonces el separador anterior sobra).</summary>
    private static bool IsTailEmpty(IReadOnlyList<Token> tokens, int from, Values values)
    {
        for (var i = from; i < tokens.Count; i++)
        {
            var t = tokens[i];
            if (t.Kind == TokenKind.Wildcard && WildcardValue(t.Text, values).Length == 0) continue;
            if (t.Kind == TokenKind.Literal && Separators.Contains(t.Text[0])) continue;
            return false;
        }
        return true;
    }

    private static string WildcardValue(string name, Values v) => name switch
    {
        Wildcards.Year4 => v.LocalMoment.ToString("yyyy", CultureInfo.InvariantCulture),
        Wildcards.Year2 => v.LocalMoment.ToString("yy", CultureInfo.InvariantCulture),
        Wildcards.Month => v.LocalMoment.ToString("MM", CultureInfo.InvariantCulture),
        Wildcards.Day => v.LocalMoment.ToString("dd", CultureInfo.InvariantCulture),
        Wildcards.Hour => v.LocalMoment.ToString("HH", CultureInfo.InvariantCulture),
        Wildcards.Minute => v.LocalMoment.ToString("mm", CultureInfo.InvariantCulture),
        Wildcards.Second => v.LocalMoment.ToString("ss", CultureInfo.InvariantCulture),
        Wildcards.Client => (v.ClientCode ?? string.Empty).Trim(),
        Wildcards.Consignee => (v.ConsigneeCode ?? string.Empty).Trim(),
        _ => throw new ArgumentOutOfRangeException(nameof(name), name, UnknownWildcardMessage(name)),
    };

    // ---------------------------------------------------------------- validación al guardar

    /// <summary>
    /// Valida un patrón de un documento de la compañía. Devuelve el mensaje (400) o null si vale. Además de <see cref="Parse"/>:
    /// el patrón escrito no pasa de <see cref="MaxPatternLength"/>; <c>{client}</c>/<c>{consignee}</c> solo si el documento los admite;
    /// el peor caso resuelto (cliente de 10, consignatario de 20, consecutivo 1) no pasa de <paramref name="maxLength"/>; y el reinicio
    /// debe estar cubierto por los comodines de fecha (<see cref="NumberResetPeriods.CoverageError"/>).
    /// </summary>
    public static string? Validate(string? pattern, string resetPeriod, string documentName, bool acceptsClient, bool acceptsConsignee,
        DateTime localNow, int maxLength = MaxResolvedLength)
    {
        var parsed = Parse(pattern);
        if (!parsed.Ok) return parsed.Error;
        if (pattern!.Length > MaxPatternLength) return $"El patrón no puede exceder {MaxPatternLength} caracteres.";
        if (parsed.UsesClient && !acceptsClient) return ClientNotAllowedMessage(documentName);
        if (parsed.UsesConsignee && !acceptsConsignee) return ConsigneeNotAllowedMessage(documentName);
        var worst = Render(parsed.Tokens, 1, WorstCase(localNow));
        if (worst.Length > maxLength) return TooLongMessage(worst.Length, worst);
        return NumberResetPeriods.CoverageError(resetPeriod, parsed);
    }

    /// <summary>
    /// Lote 252: valida el patrón de la compañía de un documento del catálogo. Igual que la otra sobrecarga, salvo que en un documento POR
    /// CLIENTE (número de envío, factura del cliente) el mensaje de {client} explica que el consecutivo ya es de cada cliente.
    /// </summary>
    public static string? Validate(NumberDocument doc, string? pattern, string resetPeriod, DateTime localNow)
    {
        ArgumentNullException.ThrowIfNull(doc);
        if (doc.PerClient && Parse(pattern) is { Ok: true, UsesClient: true }) return PerClientClientMessage(doc.NameEs);
        return Validate(pattern, resetPeriod, doc.NameEs, doc.AcceptsClient, doc.AcceptsConsignee, localNow, doc.MaxLength);
    }

    // ---------------------------------------------------------------- formatos propios del cliente (Lote 252, decisión 8)

    /// <summary>Largo máximo del formato propio del cliente tal como se escribe (Client.OrderNumberFormat/InvoiceNumberFormat/PackageNumberFormat miden NVARCHAR(40)).</summary>
    public const int MaxClientPatternLength = NumberFormat.MaxLength;

    /// <summary>Lista de comodines que acepta el formato propio del cliente (sin {client}).</summary>
    public const string ClientWildcardList = "{yyyy}, {yy}, {MM}, {dd}, {HH}, {mm}, {ss} o {consignee}";

    /// <summary>El formato propio del cliente lleva {client}: no se admite (400).</summary>
    public const string ClientPatternClientMessage = "El formato del cliente no puede llevar {client}: el número ya lleva el consecutivo propio de este cliente.";

    /// <summary>El patrón de la compañía de un documento por cliente lleva {client}: no se admite (400).</summary>
    public static string PerClientClientMessage(string documentName) => $"El documento «{documentName}» ya lleva el consecutivo de cada cliente; no puede llevar {{client}}.";

    public static string ClientUnknownWildcardMessage(string name) => $"El comodín {{{name}}} no existe. Use {ClientWildcardList}.";

    public static string ClientPatternTooLongWrittenMessage => $"El formato no puede exceder {MaxClientPatternLength} caracteres tal como se escribe (con las llaves de los comodines).";

    /// <summary>
    /// Lote 252 — valida un formato propio del cliente (orden/envío, factura del cliente, paquete; ficha del cliente). Acepta los comodines de
    /// fecha y hora y {consignee}; NO {client} (el consecutivo ya es del cliente). Devuelve el mensaje (400) o null. Reglas, en este orden: las
    /// de <see cref="Parse"/> (con la lista de comodines del cliente); escrito hasta 40 caracteres (la columna); sin {client}; el peor caso
    /// resuelto (consignatario de 20, consecutivo 1) hasta 40. Un formato sin llaves vale exactamente lo mismo que con <see cref="NumberFormat.Validate"/>.
    /// </summary>
    public static string? ValidateClientPattern(string? pattern, DateTime localNow) => ValidateClientPattern(pattern, localNow, kind: null);

    /// <summary>El formato propio del PAQUETE no lleva {client}: no se admite (400). Lote 254.</summary>
    public const string PackageClientRequiredMessage = "El formato del paquete debe llevar {client}: es lo que evita que dos clientes repitan el mismo número de paquete.";

    /// <summary>
    /// Lote 254 — igual que la otra sobrecarga, pero para el PAQUETE el formato propio DEBE llevar {client} (el código del cliente, único en la
    /// compañía): la etiqueta se escanea en almacén y en la calle sin saber de quién es, y el número del paquete no se puede repetir en toda la
    /// compañía (UX_OrderPiece_Number). Con {client} dos clientes nunca generan el mismo número aunque usen el mismo formato. Para la orden y la
    /// factura del cliente {client} sigue sin admitirse.
    /// </summary>
    public static string? ValidateClientPattern(string? pattern, DateTime localNow, string? kind)
    {
        var requireClient = IsPackageKind(kind);
        var parsed = Parse(pattern);
        if (!parsed.Ok) return parsed.UnknownWildcard is string name ? ClientUnknownWildcardMessage(name) : parsed.Error;
        if (pattern!.Length > MaxClientPatternLength)
            return pattern.Contains('{', StringComparison.Ordinal) ? ClientPatternTooLongWrittenMessage : $"El patrón no puede exceder {NumberFormat.MaxLength} caracteres.";
        if (requireClient ? !parsed.UsesClient : parsed.UsesClient) return requireClient ? PackageClientRequiredMessage : ClientPatternClientMessage;
        var worst = Render(parsed.Tokens, 1, WorstCase(localNow));
        if (worst.Length > MaxResolvedLength) return TooLongMessage(worst.Length, worst);
        return null;
    }

    /// <summary>Lote 254: ¿la clave es la del número de paquete? (el único formato propio del cliente que lleva {client}).</summary>
    public static bool IsPackageKind(string? kind) => string.Equals(kind, NumberDocumentCatalog.Package.Kind, StringComparison.Ordinal);

    /// <summary>Valores del peor caso de largo: cliente de 10 caracteres y consignatario de 20 (se ven como 'CCCCCCCCCC' y 'NNNN…').</summary>
    public static Values WorstCase(DateTime localNow) => new(localNow, new string('C', WorstClientLength), new string('N', WorstConsigneeLength));
}
