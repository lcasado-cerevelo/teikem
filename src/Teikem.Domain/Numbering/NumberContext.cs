namespace Teikem.Domain.Numbering;

/// <summary>
/// Lote 250 — lo que el alta de un documento sabe para dibujar su número: el cliente (ClientId para el ámbito del contador y su Code para
/// {client}; si falta el código y el patrón lo pide, se lee de la base), el consignatario (su Location.Code para {consignee}, o el id de la
/// ubicación para leerlo) y, solo para la ruta, la fecha del documento (la fecha del plan) que manda en el año. Pasar el cliente o el
/// consignatario a un documento que no los admite no tiene efecto (el patrón guardado nunca los lleva: se valida al guardar).
/// Lote 252: <paramref name="OwnPattern"/> = el formato propio del cliente para un número POR CLIENTE (envío, factura del cliente, paquete;
/// null o vacío = el patrón de la compañía para ese tipo). En los demás documentos no tiene efecto.
/// </summary>
public sealed record NumberContext(
    int? ClientId = null,
    string? ClientCode = null,
    int? ConsigneeLocationId = null,
    string? ConsigneeCode = null,
    DateOnly? DocumentDate = null,
    string? OwnPattern = null)
{
    /// <summary>Sin cliente ni consignatario (documentos de la compañía sin dueño: orden de compra, recibo, conteo…).</summary>
    public static readonly NumberContext None = new();

    public static NumberContext ForClient(int clientId, string? clientCode = null) => new(clientId, clientCode);

    /// <summary>
    /// Lote 252: un número POR CLIENTE de la orden de envío: el cliente (su contador), su formato propio (o null) y el código del consignatario
    /// de la orden (vacío si no tiene; si se pasa vacío no se vuelve a leer de la base).
    /// </summary>
    public static NumberContext ForClientNumber(int clientId, string? clientCode, string? ownPattern, string? consigneeCode, int? consigneeLocationId = null)
        => new(clientId, clientCode, consigneeLocationId, consigneeCode, null, ownPattern);
}

/// <summary>
/// Lote 252 — lo que decide <see cref="CompanyNumbering.Plan"/> antes de consumir el contador: los trozos del patrón con que se dibuja, el
/// reinicio efectivo, el ámbito del contador, si el patrón es el formato propio del cliente y si hay que poner el código del cliente o del
/// consignatario.
/// </summary>
public sealed record NumberPlan(NumberTemplate.ParseResult Parsed, string ResetPeriod, NumberCounterScope Scope, bool IsOwnPattern, bool UsesClientCode, bool UsesConsigneeCode);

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
    /// Lote 252 — plan del número de un documento (lógica pura que comparten el contador real y el de las pruebas):
    /// - documento POR CLIENTE (envío, factura del cliente, paquete): el formato propio del cliente si lo tiene (y es válido y sin {client}),
    ///   con el reinicio de la compañía para ese tipo REDUCIDO a lo que el formato cubre (<see cref="NumberResetPeriods.Covered"/>); si no, el
    ///   patrón de la compañía con su reinicio. El contador es SIEMPRE del cliente (falta el cliente ⇒ ArgumentException, error de programación).
    /// - documento de la compañía: su patrón con su reinicio; el contador es del cliente solo si el patrón lleva {client} (y el documento lo admite).
    /// Un patrón de la compañía que ya no vale (no debería: se valida al guardar) cae a la fábrica, como en el Lote 250.
    /// </summary>
    public static NumberPlan Plan(NumberDocument doc, string companyPattern, string companyReset, NumberContext context, DateTime localMoment)
    {
        ArgumentNullException.ThrowIfNull(doc);
        ArgumentNullException.ThrowIfNull(context);
        if (doc.PerClient && context.ClientId is null)
            throw new ArgumentException($"El número «{doc.NameEs}» se cuenta por cliente; falta el cliente.", nameof(context));

        if (doc.PerClient && !string.IsNullOrWhiteSpace(context.OwnPattern))
        {
            var own = NumberTemplate.Parse(context.OwnPattern.Trim());
            // Lote 254: el formato propio del PAQUETE lleva {client} (obligatorio al guardar); uno anterior sin {client} se sigue respetando.
            // En orden y factura {client} no se admite (el consecutivo ya es del cliente).
            if (own.Ok && (NumberTemplate.IsPackageKind(doc.Kind) || !own.UsesClient))
            {
                var ownReset = NumberResetPeriods.Covered(companyReset, own);
                return new NumberPlan(own, ownReset, new NumberCounterScope(context.ClientId, NumberResetPeriods.PeriodKey(ownReset, localMoment)),
                    true, own.UsesClient, own.UsesConsignee);
            }
        }

        var parsed = NumberTemplate.Parse(companyPattern);
        var reset = NumberResetPeriods.Normalize(companyReset);
        if (!parsed.Ok || reset is null || NumberResetPeriods.CoverageError(reset, parsed) is not null
            || (parsed.UsesClient && !doc.AcceptsClient) || (parsed.UsesConsignee && !doc.AcceptsConsignee))
        {
            parsed = NumberTemplate.Parse(doc.DefaultPattern);
            reset = doc.DefaultReset;
        }
        var usesClient = parsed.UsesClient && doc.AcceptsClient;
        var clientId = doc.PerClient || usesClient ? context.ClientId : null;
        return new NumberPlan(parsed, reset, new NumberCounterScope(clientId, NumberResetPeriods.PeriodKey(reset, localMoment)),
            false, usesClient, parsed.UsesConsignee && doc.AcceptsConsignee);
    }

    /// <summary>
    /// Momento local con el que se dibuja: el de ahora en la zona de la compañía; si el documento trae su propia fecha (la ruta: fecha del
    /// plan), esa fecha con la hora de ahora.
    /// </summary>
    public static DateTime LocalMoment(DateTime localNow, DateOnly? documentDate)
        => documentDate is DateOnly d ? d.ToDateTime(TimeOnly.FromDateTime(localNow), DateTimeKind.Unspecified) : DateTime.SpecifyKind(localNow, DateTimeKind.Unspecified);
}
