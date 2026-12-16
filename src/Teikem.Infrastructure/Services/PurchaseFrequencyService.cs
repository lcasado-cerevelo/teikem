using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence;
using F = Teikem.Domain.Sales.PurchaseFrequencyRules;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// 2026-12-15 (requerimiento 14 del plan de ventas y rutas) — FRECUENCIA DE COMPRA del cliente en una ventana de 3, 6 o 12 meses (<see cref="PurchaseFrequencyRules"/>):
/// cantidad de compras, promedio de días entre compras, la última compra, los días desde ella y lo comprado. Combina las órdenes de venta de Teikem (solicitadas, no
/// canceladas) con el historial importado de QuickBooks ANTES de su límite (la fecha de corte del Análisis de ventas y, como mucho, el primer pedido de Teikem del
/// cliente), así nada se cuenta dos veces.
/// <para>
/// Qué ve cada quien (decisión, a confirmar con Luis): la frecuencia es un dato DEL CLIENTE, así que por cliente y por lote (ids) cuenta TODAS sus órdenes, de cualquier
/// vendedor, para quien tenga sales.view o el Análisis de ventas (el vendedor la necesita para planear su visita; no ve las órdenes ajenas, solo los totales). El
/// LISTADO del Análisis de ventas (todos los clientes) sí respeta sales.viewall: sin él, solo salen los clientes del usuario (asignados a su representante o con alguna
/// orden suya, <see cref="SalesOrderOwnershipRules"/>).
/// </para>
/// Todo bajo el filtro de compañía (AsNoTracking); un cliente de otra compañía da 404.
/// </summary>
public sealed class PurchaseFrequencyService(TeikemDbContext db, ITenantContext tenant, ITenantClock clock, PermissionService permissions)
{
    private const string ClientWhat = "Cliente";

    private sealed record ClientRow(int ClientId, Guid PublicId, string Code, string Name);

    /// <summary>La frecuencia de un cliente (404 si no es de la compañía; 400 si la ventana no es 3, 6 o 12).</summary>
    public async Task<ClientPurchaseFrequencyDto> ForClientAsync(Guid clientPublicId, int? months, CancellationToken ct)
    {
        var m = Months(months);
        var client = await db.Clients.AsNoTracking().Where(c => c.PublicId == clientPublicId)
            .Select(c => new ClientRow(c.ClientId, c.PublicId, c.Code, c.Name)).FirstOrDefaultAsync(ct) ?? throw new NotFoundException(ClientWhat, clientPublicId);
        return (await ComputeAsync(new List<ClientRow> { client }, m, false, ct)).Single();
    }

    /// <summary>La frecuencia de varios clientes por su PublicId (1 a 500; los que no son de la compañía no salen), en el orden pedido.</summary>
    public async Task<PurchaseFrequencyBatchDto> ForClientsAsync(PurchaseFrequencyBatchRequest? req, CancellationToken ct)
    {
        var m = Months(req?.Months);
        var ids = (req?.ClientIds ?? Array.Empty<Guid>()).Where(g => g != Guid.Empty).Distinct().ToList();
        if (ids.Count == 0) throw new ValidationException("clientIds", F.ClientsRequiredMessage);
        if (ids.Count > F.MaxClientsPerBatch) throw new ValidationException("clientIds", F.TooManyClientsMessage);
        var found = await db.Clients.AsNoTracking().Where(c => ids.Contains(c.PublicId))
            .Select(c => new ClientRow(c.ClientId, c.PublicId, c.Code, c.Name)).ToListAsync(ct);
        var order = ids.Select((g, i) => (g, i)).ToDictionary(x => x.g, x => x.i);
        var clients = found.OrderBy(c => order[c.PublicId]).ToList();
        var (from, to) = F.Window(clock.Today, m);
        return new PurchaseFrequencyBatchDto(m, from, to, await ComputeAsync(clients, m, false, ct));
    }

    /// <summary>
    /// Listado del Análisis de ventas: los clientes activos con alguna compra (en la ventana o antes), con filtro opcional de ruta de venta (la del cliente o la de su
    /// representante). Sin sales.viewall solo salen los clientes del usuario (Restricted). Orden: los que llevan más días sin comprar primero.
    /// </summary>
    public async Task<PurchaseFrequencyBatchDto> ListAsync(int? months, int? salesRouteId, CancellationToken ct)
    {
        var m = Months(months);
        var rows = await db.Clients.AsNoTracking().Where(c => c.IsActive)
            .Select(c => new { c.ClientId, c.PublicId, c.Code, c.Name, c.SalesRouteId, c.SalesRepId }).ToListAsync(ct);
        if (salesRouteId is int route)
        {
            var repRoutes = await db.Set<SalesRep>().AsNoTracking().ToDictionaryAsync(r => r.SalesRepId, r => r.SalesRouteId, ct);
            rows = rows.Where(c => (c.SalesRouteId ?? (c.SalesRepId is int rp ? repRoutes.GetValueOrDefault(rp) : null)) == route).ToList();
        }
        var owner = await SalesOrderVisibility.RestrictToAsync(permissions, tenant, ct);
        if (owner is int me)
        {
            var myReps = await db.Set<SalesRep>().AsNoTracking().Where(r => r.UserId == me).Select(r => r.SalesRepId).ToListAsync(ct);
            var mine = (await db.SalesOrders.AsNoTracking().OwnedBy(me).Select(o => o.ClientId).Distinct().ToListAsync(ct)).ToHashSet();
            rows = rows.Where(c => (c.SalesRepId is int rp && myReps.Contains(rp)) || mine.Contains(c.ClientId)).ToList();
        }
        var clients = rows.Select(c => new ClientRow(c.ClientId, c.PublicId, c.Code, c.Name)).ToList();
        var items = (await ComputeAsync(clients, m, true, ct)).Where(x => x.LastPurchaseDate is not null)
            .OrderByDescending(x => x.DaysSinceLast ?? int.MaxValue).ThenBy(x => x.ClientName, StringComparer.CurrentCultureIgnoreCase).ToList();
        var (from, to) = F.Window(clock.Today, m);
        return new PurchaseFrequencyBatchDto(m, from, to, items, owner is not null);
    }

    /// <summary>
    /// La frecuencia de varios clientes (para el informe diario de visitas, que ya conoce los ids internos de sus clientes). Los que no son de la compañía no salen.
    /// </summary>
    public async Task<Dictionary<int, ClientPurchaseFrequencyDto>> ForClientIdsAsync(IReadOnlyCollection<int> clientIds, int months, CancellationToken ct)
    {
        if (clientIds.Count == 0) return new();
        var m = Months(months);
        var ids = clientIds.Distinct().ToList();
        var clients = await db.Clients.AsNoTracking().Where(c => ids.Contains(c.ClientId))
            .Select(c => new ClientRow(c.ClientId, c.PublicId, c.Code, c.Name)).ToListAsync(ct);
        return (await ComputeAsync(clients, m, false, ct)).ToDictionary(x => x.ClientId);
    }

    // ================================================================ cálculo

    private static int Months(int? months) => F.NormalizeMonths(months) ?? throw new ValidationException("months", F.MonthsInvalidMessage);

    /// <summary>
    /// Calcula la frecuencia de <paramref name="clients"/>. <paramref name="allClients"/> = la lista es (casi) toda la compañía: las consultas no se filtran por id (sin
    /// listas enormes de parámetros) y se cruzan en memoria.
    /// </summary>
    private async Task<List<ClientPurchaseFrequencyDto>> ComputeAsync(List<ClientRow> clients, int months, bool allClients, CancellationToken ct)
    {
        var today = clock.Today;
        var (from, to) = F.Window(today, months);
        if (clients.Count == 0) return new();
        var ids = clients.Select(c => c.ClientId).ToList();
        var (fromUtc, toUtc) = (clock.StartOfDayUtc(from), clock.StartOfDayUtc(to.AddDays(1)));

        var excluded = await db.StatusCodes.AsNoTracking()
            .Where(x => x.Entity == SalesCodes.StatusDomain && (x.InternalCode == SalesOrderStatuses.Draft || x.InternalCode == SalesOrderStatuses.Cancelled))
            .Select(x => x.StatusCodeId).ToListAsync(ct);
        var counted = db.SalesOrders.AsNoTracking().Where(o => !excluded.Contains(o.StatusCodeId));
        if (!allClients) counted = counted.Where(o => ids.Contains(o.ClientId));

        // órdenes de Teikem de la ventana (las adiciones suman, pero no son otra compra)
        var orders = await counted.Where(o => (o.RequestedAtUtc ?? o.CreatedAtUtc) >= fromUtc && (o.RequestedAtUtc ?? o.CreatedAtUtc) < toUtc)
            .Select(o => new { o.ClientId, At = o.RequestedAtUtc ?? o.CreatedAtUtc, Amount = o.Subtotal + o.ShippingCharge, IsAddition = o.ParentSalesOrderId != null })
            .ToListAsync(ct);
        // primer y último pedido de Teikem de cada cliente (de cualquier fecha hasta hoy): el primero pone el límite del historial
        var span = await counted.Where(o => o.ParentSalesOrderId == null && (o.RequestedAtUtc ?? o.CreatedAtUtc) < toUtc)
            .GroupBy(o => o.ClientId)
            .Select(g => new { ClientId = g.Key, First = g.Min(o => o.RequestedAtUtc ?? o.CreatedAtUtc), Last = g.Max(o => o.RequestedAtUtc ?? o.CreatedAtUtc) })
            .ToListAsync(ct);
        var spanBy = span.ToDictionary(x => x.ClientId, x => (First: clock.DayOf(x.First), Last: clock.DayOf(x.Last)));

        // historial importado: documentos de venta (no notas de crédito) antes de la fecha de corte, sumados por documento
        var cutoff = await db.Set<SalesAnalysisSetting>().AsNoTracking().Select(s => s.CutoffDate).FirstOrDefaultAsync(ct);
        var toExclusive = to.AddDays(1);
        var hist = db.Set<SalesHistoryLine>().AsNoTracking().Where(l => l.ClientId != null && l.TxnDate < toExclusive && !l.TxnType.Contains("Credit"));
        if (cutoff is DateOnly c) hist = hist.Where(l => l.TxnDate < c);
        if (!allClients) hist = hist.Where(l => ids.Contains(l.ClientId!.Value));
        var docs = await hist.Where(l => l.TxnDate >= from)
            .GroupBy(l => new { ClientId = l.ClientId!.Value, l.TxnDate, l.DocNumber })
            .Select(g => new { g.Key.ClientId, g.Key.TxnDate, Amount = g.Sum(x => x.Amount) })
            .ToListAsync(ct);
        var histLast = (await hist.GroupBy(l => l.ClientId!.Value).Select(g => new { ClientId = g.Key, Last = g.Max(x => x.TxnDate) }).ToListAsync(ct))
            .ToDictionary(x => x.ClientId, x => x.Last);

        var ordersBy = orders.GroupBy(o => o.ClientId).ToDictionary(g => g.Key, g => g.ToList());
        var docsBy = docs.Where(d => d.Amount > 0).GroupBy(d => d.ClientId).ToDictionary(g => g.Key, g => g.ToList());
        var result = new List<ClientPurchaseFrequencyDto>(clients.Count);
        foreach (var cl in clients)
        {
            DateOnly? firstTeikem = spanBy.TryGetValue(cl.ClientId, out var sp) ? sp.First : null;
            var limit = F.HistoryLimit(cutoff, firstTeikem);
            var events = new List<PurchaseEvent>();
            foreach (var o in ordersBy.GetValueOrDefault(cl.ClientId) ?? new())
                events.Add(new PurchaseEvent(clock.DayOf(o.At), o.Amount, false, !o.IsAddition));
            foreach (var d in docsBy.GetValueOrDefault(cl.ClientId) ?? new())
                if (F.HistoryCounts(d.TxnDate, limit)) events.Add(new PurchaseEvent(d.TxnDate, d.Amount, true));
            // la última compra de cualquier fecha: la de Teikem o, si el historial es anterior a su límite, la del historial
            DateOnly? lastEver = firstTeikem is null ? null : sp.Last;
            if (histLast.TryGetValue(cl.ClientId, out var hl) && F.HistoryCounts(hl, limit) && (lastEver is null || hl > lastEver)) lastEver = hl;
            var fq = F.Compute(events, from, to, lastEver);
            result.Add(new ClientPurchaseFrequencyDto(cl.PublicId, cl.ClientId, cl.Code, cl.Name, months, from, to, fq.OrderCount, fq.PurchaseDays, fq.AvgDaysBetween,
                fq.EnoughData, fq.FirstPurchase, fq.LastPurchase, fq.DaysSinceLast, fq.TotalAmount, fq.TeikemOrders, fq.HistoryOrders, limit));
        }
        return result;
    }
}
