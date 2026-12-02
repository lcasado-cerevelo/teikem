namespace Teikem.Domain.Numbering;

/// <summary>
/// Lote 250 — lo que el alta de un documento sabe para dibujar su número: el cliente (ClientId para el ámbito del contador y su Code para
/// {client}; si falta el código y el patrón lo pide, se lee de la base), el consignatario (su Location.Code para {consignee}, o el id de la
/// ubicación para leerlo) y, solo para la ruta, la fecha del documento (la fecha del plan) que manda en el año. Pasar el cliente o el
/// consignatario a un documento que no los admite no tiene efecto (el patrón guardado nunca los lleva: se valida al guardar).
/// </summary>
public sealed record NumberContext(
    int? ClientId = null,
    string? ClientCode = null,
    int? ConsigneeLocationId = null,
    string? ConsigneeCode = null,
    DateOnly? DocumentDate = null)
{
    /// <summary>Sin cliente ni consignatario (documentos de la compañía sin dueño: orden de compra, recibo, conteo…).</summary>
    public static readonly NumberContext None = new();

    public static NumberContext ForClient(int clientId, string? clientCode = null) => new(clientId, clientCode);
}

/// <summary>Ámbito del contador de un número: cliente (null = toda la compañía) y clave de período ('' = nunca se reinicia).</summary>
public readonly record struct NumberCounterScope(int? ClientId, string PeriodKey);

/// <summary>Lote 250 — reglas puras del ámbito del contador de un documento de la compañía.</summary>
public static class CompanyNumbering
{
    /// <summary>
    /// Ámbito del contador: si el patrón lleva {client} y hay cliente, el consecutivo es POR CLIENTE (ClientId en la llave de NumberSequence);
    /// si no, de toda la compañía (ClientId NULL). {consignee} no cambia el ámbito. La clave de período sale del reinicio y del momento local.
    /// </summary>
    public static NumberCounterScope Scope(NumberTemplate.ParseResult parsed, string resetPeriod, DateTime localMoment, int? clientId)
    {
        ArgumentNullException.ThrowIfNull(parsed);
        return new NumberCounterScope(parsed.UsesClient ? clientId : null, NumberResetPeriods.PeriodKey(resetPeriod, localMoment));
    }

    /// <summary>
    /// Momento local con el que se dibuja: el de ahora en la zona de la compañía; si el documento trae su propia fecha (la ruta: fecha del
    /// plan), esa fecha con la hora de ahora.
    /// </summary>
    public static DateTime LocalMoment(DateTime localNow, DateOnly? documentDate)
        => documentDate is DateOnly d ? d.ToDateTime(TimeOnly.FromDateTime(localNow), DateTimeKind.Unspecified) : DateTime.SpecifyKind(localNow, DateTimeKind.Unspecified);
}
