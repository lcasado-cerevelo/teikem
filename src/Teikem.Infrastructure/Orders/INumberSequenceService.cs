using Teikem.Domain.Numbering;

namespace Teikem.Infrastructure.Orders;

/// <summary>
/// Contador atómico de numeración sobre dbo.NumberSequence (Lote 3, DECISIÓN 3): ORDER/INVOICE/PACKAGE por cliente,
/// PACKBATCH por tenant (ClientId null). El TenantId sale siempre del principal.
/// Protocolo: EnsureAsync en autocommit ANTES de la transacción (crea la fila si falta, idempotente) para que dentro de
/// ella solo corra el UPDATE; NextAsync dentro de la transacción ambiente del llamador (bloqueo de fila hasta el commit:
/// serializa altas concurrentes y un rollback devuelve el número, sin huecos) o en autocommit si se llama fuera (se usa
/// para "saltar" un valor chocado con un número tecleado). Los números se dibujan siempre en NumberingRules.DrawOrder.
/// Lote 250: cada fila lleva además su clave de período (PeriodKey; '' = nunca se reinicia) y los documentos de la compañía se numeran con
/// <see cref="NextNumberAsync"/>, que toma el patrón vigente de la compañía (TenantNumbering o el de fábrica) y devuelve el número ya dibujado.
/// </summary>
public interface INumberSequenceService
{
    /// <summary>Asegura la fila del contador con clave de período '' (idempotente; ignora la carrera de UQ_NumberSequence). Llamar en autocommit, antes de abrir la transacción.</summary>
    Task EnsureAsync(string kind, int? clientId, CancellationToken ct);

    /// <summary>Lote 250: asegura la fila del contador de ese período ('' = nunca se reinicia).</summary>
    Task EnsureAsync(string kind, int? clientId, string periodKey, CancellationToken ct);

    /// <summary>
    /// Consume y devuelve el siguiente valor de la fila con clave de período '' (UPDATE … OUTPUT deleted.NextValue). Sin fila ⇒
    /// InvalidOperationException (error de programación: falta EnsureAsync), nunca de usuario. Lo usan los números POR CLIENTE de la orden
    /// de envío (ORDER/INVOICE/PACKAGE), que no cambian en el Lote 250.
    /// </summary>
    Task<long> NextAsync(string kind, int? clientId, CancellationToken ct);

    /// <summary>Lote 250: igual que <see cref="NextAsync(string, int?, CancellationToken)"/> sobre la fila de ese período.</summary>
    Task<long> NextAsync(string kind, int? clientId, string periodKey, CancellationToken ct);

    /// <summary>
    /// Lote 250 — el número de un documento de la compañía, ya dibujado: toma el patrón y el reinicio vigentes (TenantNumbering o el de fábrica
    /// de <see cref="NumberDocumentCatalog"/>), calcula la clave de período con el momento local de la compañía, decide el ámbito del contador
    /// (por cliente si el patrón lleva {client}; si no, de la compañía), consume el contador (si la fila del período aún no existe la crea dentro
    /// de la misma transacción, sin perder ni repetir números aunque dos altas corran a la vez) y dibuja el número. Se llama DENTRO de la
    /// transacción del alta, en el mismo punto donde antes se llamaba a NextAsync (no cambia el orden de bloqueo). Si el número resuelto pasa
    /// del máximo de la columna (un código de consignatario muy largo) ⇒ 422 <see cref="NumberTemplate.ResolvedTooLongMessage"/>.
    /// </summary>
    Task<string> NextNumberAsync(string kind, NumberContext context, CancellationToken ct);
}
