using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Clients;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence;
using R = Teikem.Domain.Sales.ReceivableRules;

namespace Teikem.Infrastructure.Services;

/// <summary>Ajustes del bloqueo por vencido de la compañía (Tenant.Overdue*).</summary>
public sealed record ArGuardSettings(string Mode, int GraceDays, int GraceDaysImmediate, decimal MinAmount, int MaxStaleDays)
{
    public static readonly ArGuardSettings Default = new(ArCodes.GuardOff, R.DefaultGraceDays, R.DefaultGraceDaysImmediate, R.DefaultMinAmount, R.DefaultMaxStaleDays);
}

/// <summary>Una fila con saldo del cliente ya resuelta: el vencimiento que vale y si su término es inmediato.</summary>
public sealed record ArPositionItem(ArOpenItem Item, DateOnly? EffectiveDue, bool Immediate)
{
    public ArDebit Debit => new(Item.OpenBalance, Item.DocDate, EffectiveDue, Immediate);
}

/// <summary>La posición de un cliente en la foto: sus cargos, créditos (positivo), antigüedad sin gracia y el vencido que cuenta para el bloqueo.</summary>
public sealed record ArPosition(int ClientId, IReadOnlyList<ArPositionItem> Debits, IReadOnlyList<ArOpenItem> CreditItems, decimal Credits, ArAging Aging, ArOverdue Overdue)
{
    public decimal OpenTotal => Debits.Sum(d => d.Item.OpenBalance);
    public int? OldestOverdueDays(DateOnly today)
        => Debits.Where(d => R.DaysOverdue(d.EffectiveDue, d.Item.DocDate, today) > 0).Select(d => (int?)R.DaysOverdue(d.EffectiveDue, d.Item.DocDate, today)).Max();
    public static ArPosition Empty(int clientId, ArGuardSettings s) => new(clientId, Array.Empty<ArPositionItem>(), Array.Empty<ArOpenItem>(), 0m, ArAging.Zero,
        new ArOverdue(0m, 0m, 0m, null, false));
}

/// <summary>El bloqueo evaluado para un cliente: ajustes, modos, la foto (si hay), si está desactualizada, su posición y la decisión con su mensaje.</summary>
public sealed record ArGuardEvaluation(ArGuardSettings Settings, string ClientMode, string EffectiveMode, ArImportBatch? Batch, bool Stale, ArPosition? Position,
    string Decision, string? Message)
{
    public decimal OverdueCounted => Position is { Overdue.Counts: true } p ? p.Overdue.Net : 0m;
    public int? OldestDays => Position is { Overdue.Counts: true } p ? p.Overdue.OldestDays : null;

    public SalesOverdueDto ToSalesDto(bool overridden = false)
        => new(Decision, OverdueCounted, OldestDays, Message, Stale, overridden, Batch?.CutoffDate);
}

/// <summary>
/// Lote 257 — 422 overdue_blocked: el cliente tiene vencido y el bloqueo de su compañía (o su excepción) está en BLOCK. Errors {overdue, oldestDays}. Se autoriza con
/// overrideOverdue = true y el permiso orders.overdue_override (comentario en el historial y evento de seguridad, como el crédito).
/// </summary>
public sealed class OverdueBlockedException : TeikemException
{
    /// <remarks>
    /// Lote 258: con <paramref name="extras"/> los errores agregan canRequestAuthorization («true» | «false»: se puede pedir autorización), pendingRequestId (la solicitud
    /// pendiente de la orden), activeAuthorization (la promesa de pago vigente que no alcanza para esta orden) con activeAuthorizationValidUntil (AAAA-MM-DD) y
    /// activeAuthorizationRemaining (lo que le queda). Los campos de antes (overdue, oldestDays) no cambian.
    /// </remarks>
    public OverdueBlockedException(decimal overdue, int days, OverdueBlockExtras? extras = null) : base(R.OverdueMessage(overdue, days), 422, "overdue_blocked")
    {
        var inv = System.Globalization.CultureInfo.InvariantCulture;
        var errors = new Dictionary<string, string[]>
        {
            ["overdue"] = [R.Money(overdue)],
            ["oldestDays"] = [days.ToString(inv)],
        };
        if (extras is not null)
        {
            errors["canRequestAuthorization"] = [extras.CanRequestAuthorization ? "true" : "false"];
            if (extras.PendingRequestId is Guid pending) errors["pendingRequestId"] = [pending.ToString()];
            if (extras.ActiveAuthorizationId is Guid active)
            {
                errors["activeAuthorization"] = [active.ToString()];
                if (extras.ActiveAuthorizationValidUntil is DateOnly until) errors["activeAuthorizationValidUntil"] = [until.ToString("yyyy-MM-dd", inv)];
                if (extras.ActiveAuthorizationRemaining is decimal remaining) errors["activeAuthorizationRemaining"] = [R.Money(remaining)];
            }
        }
        Errors = errors;
        Extras = extras;
    }

    /// <summary>Lote 258: lo que la pantalla necesita para ofrecer «Pedir autorización» (null en las llamadas de antes).</summary>
    public OverdueBlockExtras? Extras { get; }
}

/// <summary>Lote 258 — lo que agrega el 422 overdue_blocked: si se puede pedir autorización, la solicitud pendiente y la promesa de pago vigente que no alcanza.</summary>
public sealed record OverdueBlockExtras(bool CanRequestAuthorization, Guid? PendingRequestId = null, Guid? ActiveAuthorizationId = null,
    DateOnly? ActiveAuthorizationValidUntil = null, decimal? ActiveAuthorizationRemaining = null);

/// <summary>Lote 257 — 409 large_change: confirmar el reporte dejaría muchas facturas abiertas como cobradas o por confirmar; se exige confirmLargeChange = true.</summary>
public sealed class ReceivableLargeChangeException : TeikemException
{
    public ReceivableLargeChangeException(int leaving, int previouslyOpen) : base(R.LargeChangeMessage(leaving, previouslyOpen), 409, "large_change")
    {
        Errors = new Dictionary<string, string[]>
        {
            ["leavingOpen"] = [leaving.ToString(System.Globalization.CultureInfo.InvariantCulture)],
            ["previouslyOpen"] = [previouslyOpen.ToString(System.Globalization.CultureInfo.InvariantCulture)],
        };
    }
}

/// <summary>
/// Lote 257 — consultas compartidas de cuentas por cobrar (sin DI propio: las usan el importador, el informe y la orden de venta, que ya tiene su DbContext): los
/// ajustes del bloqueo, la foto vigente (el último lote confirmado y activo), la posición de los clientes y el bloqueo de un cliente. Todo filtrado por la compañía
/// de la sesión (el filtro de tenant del DbContext).
/// </summary>
public static class ReceivableQueries
{
    public static async Task<ArGuardSettings> SettingsAsync(TeikemDbContext db, int tenantId, CancellationToken ct)
        => await db.Tenants.AsNoTracking().Where(t => t.TenantId == tenantId)
               .Select(t => new ArGuardSettings(t.OverdueGuardMode, t.OverdueGraceDays, t.OverdueGraceDaysImmediate, t.OverdueMinAmount, t.OverdueMaxStaleDays))
               .FirstOrDefaultAsync(ct) ?? ArGuardSettings.Default;

    /// <summary>La foto vigente: el lote activo confirmado más reciente (null = nunca se confirmó un reporte).</summary>
    public static Task<ArImportBatch?> CurrentBatchAsync(TeikemDbContext db, CancellationToken ct)
        => db.Set<ArImportBatch>().AsNoTracking().Where(b => b.IsActive).OrderByDescending(b => b.ImportedAtUtc).ThenByDescending(b => b.ArImportBatchId).FirstOrDefaultAsync(ct);

    /// <summary>Términos de pago (código) de los clientes.</summary>
    public static async Task<Dictionary<int, string?>> ClientTermsAsync(TeikemDbContext db, IReadOnlyCollection<int> clientIds, CancellationToken ct)
    {
        if (clientIds.Count == 0) return new Dictionary<int, string?>();
        var rows = await db.Set<Client>().AsNoTracking().Where(c => clientIds.Contains(c.ClientId)).Select(c => new { c.ClientId, c.PaymentTermLookupId }).ToListAsync(ct);
        var termIds = rows.Where(r => r.PaymentTermLookupId != null).Select(r => r.PaymentTermLookupId!.Value).Distinct().ToList();
        var codes = termIds.Count == 0 ? new Dictionary<int, string>()
            : await db.LookupCodes.AsNoTracking().Where(l => termIds.Contains(l.LookupCodeId)).ToDictionaryAsync(l => l.LookupCodeId, l => l.InternalCode, ct);
        return rows.ToDictionary(r => r.ClientId, r => r.PaymentTermLookupId is int t ? codes.GetValueOrDefault(t) : null);
    }

    /// <summary>
    /// Posición de los clientes en la foto (null = todos los que tienen filas). Cargo = saldo positivo (vence según Teikem si es conciliada; si no, según QuickBooks);
    /// crédito = saldo negativo. El vencido que cuenta usa la gracia de términos inmediatos o con días.
    /// </summary>
    public static async Task<Dictionary<int, ArPosition>> PositionsAsync(TeikemDbContext db, ArImportBatch batch, IReadOnlyCollection<int>? clientIds, DateOnly today,
        ArGuardSettings s, CancellationToken ct)
    {
        var batchId = batch.ArImportBatchId;
        var q = db.Set<ArOpenItem>().AsNoTracking().Where(i => i.ArImportBatchId == batchId && i.ClientId != null);
        if (clientIds is not null)
        {
            var ids = clientIds.ToList();
            q = q.Where(i => ids.Contains(i.ClientId!.Value));
        }
        var items = await q.ToListAsync(ct);
        var terms = await ClientTermsAsync(db, items.Select(i => i.ClientId!.Value).Distinct().ToList(), ct);
        return items.GroupBy(i => i.ClientId!.Value).ToDictionary(g => g.Key, g => Position(g.Key, g, terms.GetValueOrDefault(g.Key), today, s));
    }

    /// <summary>La posición de un cliente con sus filas (pura salvo los datos).</summary>
    public static ArPosition Position(int clientId, IEnumerable<ArOpenItem> items, string? clientTerm, DateOnly today, ArGuardSettings s)
    {
        var debits = new List<ArPositionItem>();
        var credits = new List<ArOpenItem>();
        foreach (var i in items)
        {
            if (R.IsCredit(i.OpenBalance)) { credits.Add(i); continue; }
            var due = R.EffectiveDueDate(i.Origin, i.DueDateTeikem, i.DueDate, i.DocDate, i.TermsRaw);
            var term = i.Origin == ArCodes.OriginMatched ? clientTerm ?? R.QuickBooksTermCode(i.TermsRaw) : R.QuickBooksTermCode(i.TermsRaw);
            debits.Add(new ArPositionItem(i, due, R.IsImmediate(term, i.DocDate, due)));
        }
        var creditSum = -credits.Sum(c => c.OpenBalance);
        var list = debits.Select(d => d.Debit).ToList();
        return new ArPosition(clientId, debits.OrderBy(d => d.EffectiveDue ?? d.Item.DocDate).ThenBy(d => d.Item.DocNumber).ToList(),
            credits.OrderBy(c => c.DocDate).ToList(), creditSum, R.Aging(list, today), R.Overdue(list, creditSum, today, s.GraceDays, s.GraceDaysImmediate, s.MinAmount));
    }

    /// <summary>
    /// El bloqueo para un cliente. Con <paramref name="full"/> = false y el modo efectivo en OFF no lee la foto (la orden de venta solo necesita la decisión).
    /// </summary>
    public static async Task<ArGuardEvaluation> EvaluateAsync(TeikemDbContext db, DateOnly today, int tenantId, int clientId, bool full, CancellationToken ct)
    {
        var s = await SettingsAsync(db, tenantId, ct);
        var clientMode = await db.Set<Client>().AsNoTracking().Where(c => c.ClientId == clientId).Select(c => c.OverdueGuard).FirstOrDefaultAsync(ct);
        var normalizedClient = R.ParseClientMode(clientMode) ?? ArCodes.ClientInherit;
        var effective = R.EffectiveMode(s.Mode, normalizedClient);
        if (!full && effective == ArCodes.GuardOff)
            return new ArGuardEvaluation(s, normalizedClient, effective, null, false, null, ArCodes.DecisionNone, null);
        var batch = await CurrentBatchAsync(db, ct);
        if (batch is null) return new ArGuardEvaluation(s, normalizedClient, effective, null, false, null, ArCodes.DecisionNone, null);
        var stale = R.IsStale(batch.CutoffDate, today, s.MaxStaleDays);
        var position = (await PositionsAsync(db, batch, new[] { clientId }, today, s, ct)).GetValueOrDefault(clientId) ?? ArPosition.Empty(clientId, s);
        return Decide(s, normalizedClient, effective, batch, stale, position);
    }

    /// <summary>La decisión y su mensaje con la posición ya calculada.</summary>
    public static ArGuardEvaluation Decide(ArGuardSettings s, string clientMode, string effective, ArImportBatch? batch, bool stale, ArPosition position)
    {
        var decision = R.Decide(effective, batch is not null, stale, position.Overdue.Counts);
        // el aviso de datos desactualizados va aparte (Stale; R.StaleDataMessage): el mensaje es siempre la plantilla exacta (se traduce entera)
        var message = decision == ArCodes.DecisionNone ? null : R.OverdueMessage(position.Overdue.Net, position.Overdue.OldestDays ?? 0);
        return new ArGuardEvaluation(s, clientMode, effective, batch, stale, position, decision, message);
    }
}
