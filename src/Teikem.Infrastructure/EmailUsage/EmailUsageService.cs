using System.Globalization;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Platform;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence;

namespace Teikem.Infrastructure.EmailUsage;

/// <summary>
/// 2026-12-17 — «Correos enviados» del administrador de la plataforma (el controlador exige la política PlatformAdmin): el consumo por día o por mes, los
/// límites con su estado (crear, cambiar, encender/apagar, eliminar = DeletedAtUtc) y el historial de avisos. Fechas en el calendario UTC.
/// </summary>
public sealed class EmailUsageService(TeikemDbContext db, ITenantContext tenant, EmailUsageAlertService alerts)
{
    public const string NoTenantFilter = "none";

    /// <summary>
    /// El consumo de <paramref name="from"/> a <paramref name="to"/> (ambos incluidos; por omisión del día 1 del mes a hoy), por día o por mes, compañía,
    /// cuenta y tipo. <paramref name="tenantFilter"/> = PublicId de la compañía o «none» (sin compañía); vacío = todas.
    /// </summary>
    public async Task<EmailUsageReportDto> UsageAsync(DateOnly? from, DateOnly? to, string? groupBy, string? tenantFilter, string? kind, string? account, CancellationToken ct)
    {
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var f = from ?? new DateOnly(today.Year, today.Month, 1);
        var t = to ?? today;
        if (f > t) throw new ValidationException("from", EmailUsageRules.RangeInvertedMessage);
        if (t.DayNumber - f.DayNumber + 1 > EmailUsageRules.MaxRangeDays) throw new ValidationException("to", EmailUsageRules.RangeTooLongMessage);
        var group = EmailUsageRules.Code(groupBy) ?? "DAY";
        if (group is not ("DAY" or "MONTH")) throw new ValidationException("groupBy", EmailUsageRules.GroupByInvalidMessage);

        var q = db.Set<EmailUsageDay>().AsNoTracking().Where(d => d.UsageDate >= f && d.UsageDate <= t);
        if (!string.IsNullOrWhiteSpace(tenantFilter))
        {
            if (string.Equals(tenantFilter.Trim(), NoTenantFilter, StringComparison.OrdinalIgnoreCase)) q = q.Where(d => d.SenderTenantId == null);
            else if (Guid.TryParse(tenantFilter, out var pid))
            {
                var tid = await TenantIdAsync(pid, ct);
                q = q.Where(d => d.SenderTenantId == tid);
            }
            else throw new NotFoundException("Compañía", tenantFilter, feminine: true);
        }
        var k = EmailUsageRules.Code(kind);
        if (k is not null) q = q.Where(d => d.Kind == k);
        var acct = BrevoAccountRules.Normalize(account);
        if (acct is not null) q = q.Where(d => d.AccountKey == acct);

        var provider = EmailUsageChannels.Provider;
        var rows = await q.GroupBy(d => new { d.UsageDate, d.SenderTenantId, d.AccountKey, d.Kind })
            .Select(g => new
            {
                g.Key.UsageDate, g.Key.SenderTenantId, g.Key.AccountKey, g.Key.Kind,
                Recipients = g.Sum(x => x.Channel == provider ? x.Recipients : 0),
                Messages = g.Sum(x => x.Channel == provider ? x.Messages : 0),
                Failed = g.Sum(x => x.FailedRecipients),
                Uncounted = g.Sum(x => x.Channel != provider ? x.Recipients : 0),
            }).ToListAsync(ct);
        var ids = rows.Where(r => r.SenderTenantId != null).Select(r => r.SenderTenantId!.Value).Distinct().ToList();
        var tenants = await db.Tenants.IgnoreQueryFilters().AsNoTracking().Where(x => ids.Contains(x.TenantId))
            .Select(x => new { x.TenantId, x.PublicId, x.Name }).ToDictionaryAsync(x => x.TenantId, ct);

        var list = rows
            .GroupBy(r => new { Period = group == "MONTH" ? r.UsageDate.ToString("yyyy-MM", CultureInfo.InvariantCulture) : r.UsageDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), r.SenderTenantId, r.AccountKey, r.Kind })
            .Select(g =>
            {
                var tn = g.Key.SenderTenantId is int id && tenants.TryGetValue(id, out var x) ? x : null;
                return new EmailUsageRowDto(g.Key.Period, tn?.PublicId, tn?.Name, g.Key.AccountKey, g.Key.Kind,
                    g.Sum(r => r.Recipients), g.Sum(r => r.Messages), g.Sum(r => r.Failed), g.Sum(r => r.Uncounted));
            })
            .OrderByDescending(r => r.Period, StringComparer.Ordinal).ThenBy(r => r.TenantName ?? string.Empty, StringComparer.OrdinalIgnoreCase).ThenBy(r => r.Kind, StringComparer.Ordinal)
            .ToList();
        var totals = new EmailUsageTotalsDto(list.Sum(r => (long)r.Recipients), list.Sum(r => (long)r.Messages), list.Sum(r => (long)r.Failed), list.Sum(r => (long)r.Uncounted));
        return new EmailUsageReportDto(f, t, group, list, totals);
    }

    public async Task<IReadOnlyList<EmailUsageLimitDto>> LimitsAsync(CancellationToken ct)
    {
        var limits = await db.Set<EmailUsageLimit>().AsNoTracking().Where(l => l.DeletedAtUtc == null).OrderBy(l => l.Name).ToListAsync(ct);
        var result = new List<EmailUsageLimitDto>(limits.Count);
        foreach (var l in limits) result.Add(await ToDtoAsync(l, ct));
        return result;
    }

    public async Task<EmailUsageLimitDto> CreateLimitAsync(EmailUsageLimitRequest req, CancellationToken ct)
    {
        var limit = new EmailUsageLimit { PublicId = Guid.NewGuid(), CreatedAtUtc = DateTime.UtcNow, CreatedBy = tenant.UserId, IsActive = req.IsActive ?? true };
        await ApplyAsync(limit, req, ct);
        db.Set<EmailUsageLimit>().Add(limit);
        await SaveAsync(ct);
        return await AfterChangeAsync(limit, ct);
    }

    public async Task<EmailUsageLimitDto> UpdateLimitAsync(Guid publicId, EmailUsageLimitRequest req, CancellationToken ct)
    {
        var limit = await FindAsync(publicId, ct);
        await ApplyAsync(limit, req, ct);
        if (req.IsActive is bool active) limit.IsActive = active;
        (limit.UpdatedAtUtc, limit.UpdatedBy) = (DateTime.UtcNow, tenant.UserId);
        await SaveAsync(ct);
        return await AfterChangeAsync(limit, ct);
    }

    public async Task<EmailUsageLimitDto> SetActiveAsync(Guid publicId, bool isActive, CancellationToken ct)
    {
        var limit = await FindAsync(publicId, ct);
        if (limit.IsActive != isActive)
        {
            (limit.IsActive, limit.UpdatedAtUtc, limit.UpdatedBy) = (isActive, DateTime.UtcNow, tenant.UserId);
            await db.SaveChangesAsync(ct);
        }
        return await AfterChangeAsync(limit, ct);
    }

    /// <summary>Eliminar: deja de verse y de avisar (DeletedAtUtc); sus avisos quedan en el historial.</summary>
    public async Task DeleteLimitAsync(Guid publicId, CancellationToken ct)
    {
        var limit = await FindAsync(publicId, ct);
        (limit.DeletedAtUtc, limit.DeletedBy, limit.IsActive) = (DateTime.UtcNow, tenant.UserId, false);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Los avisos más recientes primero (hasta <paramref name="take"/>, 1–500; por omisión 200).</summary>
    public async Task<IReadOnlyList<EmailUsageAlertDto>> AlertsAsync(int take, CancellationToken ct)
    {
        take = Math.Clamp(take <= 0 ? 200 : take, 1, 500);
        var rows = await (from a in db.Set<EmailUsageAlert>().AsNoTracking()
                          join l in db.Set<EmailUsageLimit>().AsNoTracking() on a.EmailUsageLimitId equals l.EmailUsageLimitId
                          orderby a.EmailUsageAlertId descending
                          select new { a, l.PublicId, l.Name, l.Scope, l.ScopeTenantId, l.ScopeAccountKey }).Take(take).ToListAsync(ct);
        var ids = rows.Where(r => r.ScopeTenantId != null).Select(r => r.ScopeTenantId!.Value).Distinct().ToList();
        var names = await db.Tenants.IgnoreQueryFilters().AsNoTracking().Where(t => ids.Contains(t.TenantId)).ToDictionaryAsync(t => t.TenantId, t => t.Name, ct);
        return rows.Select(r => new EmailUsageAlertDto(r.a.EmailUsageAlertId, r.PublicId, r.Name, r.Scope,
            r.ScopeTenantId is int id ? names.GetValueOrDefault(id) : null, r.ScopeAccountKey, r.a.Period, r.a.PeriodStart, r.a.Threshold, r.a.Consumed, r.a.Cap,
            r.a.CreatedAtUtc, r.a.BellCount, r.a.EmailsSent, r.a.EmailsFailed, r.a.EmailStatus)).ToList();
    }

    private async Task ApplyAsync(EmailUsageLimit limit, EmailUsageLimitRequest req, CancellationToken ct)
    {
        if (EmailUsageRules.Validate(req.Name, req.Scope, req.TenantPublicId is not null, req.AccountKey, req.Period, req.Cap) is { } err)
            throw new ValidationException(err.Field, err.Message);
        var scope = EmailUsageRules.Code(req.Scope)!;
        limit.Name = req.Name!.Trim();
        limit.Scope = scope;
        limit.ScopeTenantId = scope == EmailUsageScopes.Tenant ? await TenantIdAsync(req.TenantPublicId!.Value, ct) : null;
        limit.ScopeAccountKey = scope == EmailUsageScopes.BrevoAccount ? BrevoAccountRules.Normalize(req.AccountKey) : null;
        limit.Period = EmailUsageRules.Code(req.Period)!;
        limit.Cap = req.Cap!.Value;
        var name = limit.Name;
        var id = limit.EmailUsageLimitId;
        if (await db.Set<EmailUsageLimit>().AnyAsync(l => l.DeletedAtUtc == null && l.Name == name && l.EmailUsageLimitId != id, ct))
            throw new ConflictException(EmailUsageRules.NameTakenMessage);
    }

    private async Task SaveAsync(CancellationToken ct)
    {
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException ex) when (ex.InnerException is SqlException { Number: 2601 or 2627 })
        {
            throw new ConflictException(EmailUsageRules.NameTakenMessage);   // dos altas con el mismo nombre a la vez
        }
    }

    /// <summary>Al crear, cambiar o encender: se revisa ya (bajar el tope por debajo de lo consumido avisa sin esperar otro correo; lo ya avisado no se repite).</summary>
    private async Task<EmailUsageLimitDto> AfterChangeAsync(EmailUsageLimit limit, CancellationToken ct)
    {
        if (limit.IsActive && limit.DeletedAtUtc is null)
        {
            using (EmailSendContext.Use(kind: EmailUsageKinds.UsageAlert, suppressAlerts: true))
                await alerts.EvaluateAsync(DateTime.UtcNow, limit.EmailUsageLimitId, ct);
        }
        return await ToDtoAsync(limit, ct);
    }

    private async Task<EmailUsageLimitDto> ToDtoAsync(EmailUsageLimit l, CancellationToken ct)
    {
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var start = EmailUsageRules.PeriodStart(l.Period, today);
        var end = EmailUsageRules.PeriodEndExclusive(l.Period, start);
        var consumed = await alerts.ConsumedAsync(l, start, end, ct);
        var id = l.EmailUsageLimitId;
        var period = l.Period;
        var sent = await db.Set<EmailUsageAlert>().AsNoTracking()
            .Where(a => a.EmailUsageLimitId == id && a.Period == period && a.PeriodStart == start).Select(a => new { a.Threshold, a.CreatedAtUtc }).ToListAsync(ct);
        var tn = l.ScopeTenantId is int tid
            ? await db.Tenants.IgnoreQueryFilters().AsNoTracking().Where(t => t.TenantId == tid).Select(t => new { t.PublicId, t.Name }).FirstOrDefaultAsync(ct)
            : null;
        return new EmailUsageLimitDto(l.PublicId, l.Name, l.Scope, tn?.PublicId, tn?.Name, l.ScopeAccountKey, l.Period, l.Cap, l.IsActive, consumed,
            EmailUsageRules.Percent(consumed, l.Cap), start, end,
            sent.Where(s => s.Threshold == EmailUsageRules.WarningThreshold).Select(s => (DateTime?)s.CreatedAtUtc).FirstOrDefault(),
            sent.Where(s => s.Threshold == EmailUsageRules.FullThreshold).Select(s => (DateTime?)s.CreatedAtUtc).FirstOrDefault());
    }

    private async Task<EmailUsageLimit> FindAsync(Guid publicId, CancellationToken ct)
        => await db.Set<EmailUsageLimit>().FirstOrDefaultAsync(l => l.PublicId == publicId && l.DeletedAtUtc == null, ct)
           ?? throw new NotFoundException("Límite de correos", publicId);

    private async Task<int> TenantIdAsync(Guid publicId, CancellationToken ct)
        => await db.Tenants.IgnoreQueryFilters().AsNoTracking().Where(t => t.PublicId == publicId).Select(t => (int?)t.TenantId).FirstOrDefaultAsync(ct)
           ?? throw new NotFoundException("Compañía", publicId, feminine: true);
}
