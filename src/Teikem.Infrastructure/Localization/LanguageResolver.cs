using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Common;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Persistence;

namespace Teikem.Infrastructure.Localization;

/// <summary>
/// Mensajes bilingües F2 — implementación de <see cref="ILanguageResolver"/> («¿quién va a leer esto?», §6.4 del plan). Las lecturas van sin
/// filtros globales y sin seguimiento: se buscan por id (sirven igual desde un job sin compañía en el contexto) y solo devuelven un código de idioma.
/// Desde la decisión de Luis del 2026-12-02 nadie se queda sin idioma (AspNetUsers.PreferredLang, Driver.PreferredLang y Client.NoticeLang son NOT NULL
/// DEFAULT 'es'): la persona o el cliente siempre deciden; la cadena persona → cliente → compañía → «es» queda solo para un registro que no exista o un
/// valor que no sea «es»/«en».
/// </summary>
public sealed class LanguageResolver(TeikemDbContext db, ITenantContext tenant) : ILanguageResolver
{
    public string ForRequest() => PreferredLanguageRules.Pick(tenant.Lang);

    public async Task<string> ForUserAsync(int userId, int? tenantId = null, int? clientId = null, CancellationToken ct = default)
    {
        var user = await db.Users.IgnoreQueryFilters().AsNoTracking().Where(u => u.Id == userId)
            .Select(u => new { u.PreferredLang, u.DefaultTenantId }).FirstOrDefaultAsync(ct);
        if (PreferredLanguageRules.Normalize(user?.PreferredLang) is string own) return own;
        if (clientId is int cid)
        {
            var client = await ClientAsync(cid, ct);
            if (PreferredLanguageRules.Normalize(client?.NoticeLang) is string clientLang) return clientLang;
            tenantId ??= client?.TenantId;
        }
        return await ForTenantAsync(tenantId ?? user?.DefaultTenantId, ct);
    }

    public async Task<string> ForClientAsync(int clientId, CancellationToken ct = default)
    {
        var client = await ClientAsync(clientId, ct);
        if (PreferredLanguageRules.Normalize(client?.NoticeLang) is string clientLang) return clientLang;
        return await ForTenantAsync(client?.TenantId, ct);
    }

    public async Task<string> ForDriverAsync(int driverId, CancellationToken ct = default)
    {
        var driver = await db.Drivers.IgnoreQueryFilters().AsNoTracking().Where(d => d.DriverId == driverId)
            .Select(d => new { d.UserId, d.PreferredLang, d.TenantId }).FirstOrDefaultAsync(ct);
        if (driver is null) return PreferredLanguageRules.Spanish;
        if (driver.UserId is int uid)
        {
            var userLang = await db.Users.IgnoreQueryFilters().AsNoTracking().Where(u => u.Id == uid).Select(u => u.PreferredLang).FirstOrDefaultAsync(ct);
            if (PreferredLanguageRules.Normalize(userLang) is string own) return own;
        }
        if (PreferredLanguageRules.Normalize(driver.PreferredLang) is string driverLang) return driverLang;
        return await ForTenantAsync(driver.TenantId, ct);
    }

    public async Task<string> ForTenantAsync(int? tenantId, CancellationToken ct = default)
    {
        if (tenantId is not int tid) return PreferredLanguageRules.Spanish;
        var lang = await db.Tenants.IgnoreQueryFilters().AsNoTracking().Where(t => t.TenantId == tid).Select(t => t.DefaultLangCode).FirstOrDefaultAsync(ct);
        return PreferredLanguageRules.Pick(lang);
    }

    public async Task<string> ForAuthEmailAsync(AuthEmailRequester requester, int? recipientUserId, int? tenantId = null, int? clientId = null, CancellationToken ct = default)
    {
        if (requester == AuthEmailRequester.Self) return ForRequest();
        if (recipientUserId is int uid) return await ForUserAsync(uid, tenantId, clientId, ct);
        if (clientId is int cid)
        {
            var client = await ClientAsync(cid, ct);
            if (PreferredLanguageRules.Normalize(client?.NoticeLang) is string clientLang) return clientLang;
            tenantId ??= client?.TenantId;
        }
        return await ForTenantAsync(tenantId, ct);
    }

    private sealed record ClientLang(string? NoticeLang, int TenantId);

    private Task<ClientLang?> ClientAsync(int clientId, CancellationToken ct)
        => db.Clients.IgnoreQueryFilters().AsNoTracking().Where(c => c.ClientId == clientId)
            .Select(c => new ClientLang(c.NoticeLang, c.TenantId)).FirstOrDefaultAsync(ct);
}
