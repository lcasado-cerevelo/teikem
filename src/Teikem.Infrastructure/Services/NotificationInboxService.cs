using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Notifications;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Notifications;
using Teikem.Infrastructure.Persistence;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Lote 51 — la bandeja de avisos de la persona que inició sesión (la campanita): solo ve y toca los suyos, de la compañía activa.
/// No pide permiso (cada quien su bandeja). Silenciar solo aplica a los eventos opcionales.
/// 2026-12-17: el administrador de la plataforma ve además, desde CUALQUIER compañía, sus avisos de plataforma (límites de correo,
/// <see cref="Teikem.Domain.Platform.EmailUsageRules.BellEventCode"/>), que se guardan en su compañía predeterminada.
/// </summary>
public sealed class NotificationInboxService(TeikemDbContext db, ITenantContext tenant, NotificationEventCatalog catalog)
{
    private int UserId => ((TenantContext)tenant).RequireUserId();

    /// <summary>Los avisos de la persona en la compañía activa; al administrador de la plataforma, también los de plataforma de cualquier compañía.</summary>
    private IQueryable<UserNotification> Mine(int uid)
    {
        if (!tenant.IsPlatformAdmin) return db.UserNotifications.Where(n => n.UserId == uid);
        var current = tenant.TenantId ?? -1;
        const string platform = Teikem.Domain.Platform.EmailUsageRules.BellEventCode;
        return db.UserNotifications.IgnoreQueryFilters().Where(n => n.UserId == uid && (n.TenantId == current || n.EventCode == platform));
    }

    public async Task<PagedResult<UserNotificationDto>> ListAsync(bool unreadOnly, int skip, int take, CancellationToken ct)
    {
        skip = Math.Max(0, skip);
        take = Math.Clamp(take <= 0 ? 20 : take, 1, 100);
        var uid = UserId;
        var q = Mine(uid).AsNoTracking();
        if (unreadOnly) q = q.Where(n => !n.IsRead);
        var total = await q.CountAsync(ct);
        var rows = await q.OrderByDescending(n => n.UserNotificationId).Skip(skip).Take(take).ToListAsync(ct);
        var senders = await SendersAsync(rows, ct);
        return new PagedResult<UserNotificationDto>(rows.Select(n => ToDto(n, senders)).ToList(), total, skip, take);
    }

    public async Task<UnreadCountDto> UnreadCountAsync(CancellationToken ct)
    {
        var uid = UserId;
        return new UnreadCountDto(await Mine(uid).AsNoTracking().CountAsync(n => !n.IsRead, ct));
    }

    public async Task<UserNotificationDto> MarkReadAsync(long id, CancellationToken ct)
    {
        var uid = UserId;
        var n = await Mine(uid).FirstOrDefaultAsync(x => x.UserNotificationId == id, ct) ?? throw new NotFoundException("Aviso");
        if (!n.IsRead)
        {
            n.IsRead = true;
            n.ReadAtUtc = DateTime.UtcNow;
            await db.SaveChangesAsync(ct);
        }
        return ToDto(n, await SendersAsync(new[] { n }, ct));
    }

    public async Task<MarkedReadDto> MarkAllReadAsync(CancellationToken ct)
    {
        var uid = UserId;
        var now = DateTime.UtcNow;
        var marked = await Mine(uid).Where(n => !n.IsRead)
            .ExecuteUpdateAsync(s => s.SetProperty(n => n.IsRead, true).SetProperty(n => n.ReadAtUtc, now), ct);
        return new MarkedReadDto(marked);
    }

    /// <summary>Los eventos que se pueden silenciar y cuáles tiene silenciados.</summary>
    public async Task<IReadOnlyList<NotificationPrefDto>> PrefsAsync(CancellationToken ct)
    {
        var uid = UserId;
        var muted = (await db.UserNotificationPrefs.AsNoTracking().Where(p => p.UserId == uid && p.IsMuted).Select(p => p.EventCode).ToListAsync(ct)).ToHashSet(StringComparer.Ordinal);
        return catalog.All.Where(e => e.IsOptional).OrderBy(e => e.NameEs, StringComparer.CurrentCultureIgnoreCase)
            .Select(e => new NotificationPrefDto(e.Code, e.NameEs, e.NameEn, muted.Contains(e.Code))).ToList();
    }

    public async Task<NotificationPrefDto> SetMutedAsync(string eventCode, NotificationPrefRequest req, CancellationToken ct)
    {
        var def = catalog.Find(eventCode) ?? throw new NotFoundException("Evento de aviso");
        if (!def.IsOptional) throw new ConflictException(NotificationRules.NotMutableMessage);
        var uid = UserId;
        var tenantId = ((TenantContext)tenant).RequireTenantId();
        var muted = req.Muted ?? true;
        var pref = await db.UserNotificationPrefs.FirstOrDefaultAsync(p => p.UserId == uid && p.EventCode == def.Code, ct);
        if (pref is null) db.UserNotificationPrefs.Add(pref = new UserNotificationPref { TenantId = tenantId, UserId = uid, EventCode = def.Code, IsMuted = muted });
        else pref.IsMuted = muted;
        await db.SaveChangesAsync(ct);
        return new NotificationPrefDto(def.Code, def.NameEs, def.NameEn, muted);
    }

    /// <summary>Quién envió cada aviso manual (Announcement.SentBy → nombre); los avisos de las reglas no tienen remitente.</summary>
    private async Task<Dictionary<long, string>> SendersAsync(IReadOnlyCollection<UserNotification> rows, CancellationToken ct)
    {
        var ids = rows.Where(n => n.AnnouncementId != null).Select(n => n.AnnouncementId!.Value).Distinct().ToList();
        if (ids.Count == 0) return new Dictionary<long, string>();
        var pairs = await (from a in db.Announcements.AsNoTracking()
                           where ids.Contains(a.AnnouncementId)
                           join u in db.Users.AsNoTracking() on a.SentBy equals u.Id
                           select new { a.AnnouncementId, u.FullName, u.Email }).ToListAsync(ct);
        return pairs.ToDictionary(p => p.AnnouncementId, p => string.IsNullOrWhiteSpace(p.FullName) ? p.Email ?? string.Empty : p.FullName);
    }

    private static UserNotificationDto ToDto(UserNotification n, Dictionary<long, string> senders)
        => new(n.UserNotificationId, n.EventCode, n.Title, n.Body, n.LinkUrl, n.IsRead, n.CreatedAtUtc, n.AnnouncementId is long a && senders.TryGetValue(a, out var from) ? from : null);
}
