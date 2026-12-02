using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Common;
using Teikem.Domain.Identity;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Mensajes bilingües F2 (docs/plan-mensajes-bilingues.md §6.4) — el idioma preferido de la persona guardado en el servidor (AspNetUsers.PreferredLang).
/// Desde la decisión de Luis del 2026-12-02 nadie se queda sin idioma: la columna es NOT NULL DEFAULT 'es' y cada alta pone el que se le dé o el de la
/// compañía (<see cref="ForNewPersonAsync"/>). Lo cambia la propia persona con el selector de idioma (PUT /api/v1/me/language, cualquier sesión: personal,
/// portal, chofer y aparatos). El inicio de sesión ya no lo llena con el idioma de la pantalla: solo lo repara si un dato inconsistente lo dejara sin
/// idioma (<see cref="EnsureAsync"/>). En pantalla manda siempre lo elegido en el navegador (decisión de Luis, 2026-12-02): esta columna sirve para lo
/// que la persona lee sin tener la pantalla abierta (correos, avisos) y para arrancar en una computadora nueva.
/// Se escribe con un UPDATE dirigido a la columna (sin el ConcurrencyStamp de Identity ni bitácora), igual que LastLoginUtc.
/// </summary>
public sealed class PreferredLanguageService(TeikemDbContext db, ITenantContext tenant)
{
    /// <summary>Guarda el idioma de la persona de la sesión. 400 <see cref="PreferredLanguageRules.InvalidMessage"/> si no es «es» ni «en»; 401 sin sesión.</summary>
    public async Task<PreferredLanguageDto> SetMineAsync(string? lang, CancellationToken ct)
    {
        var value = PreferredLanguageRules.Normalize(lang) ?? throw new ValidationException("lang", PreferredLanguageRules.InvalidMessage);
        var userId = tenant.UserId ?? throw new UnauthorizedException();
        // Toda sesión (personal, portal, chofer, aparato) es de un usuario: el chofer sin usuario no inicia sesión, su idioma lo guarda la ficha del chofer.
        var updated = await db.Users.IgnoreQueryFilters().Where(u => u.Id == userId).ExecuteUpdateAsync(s => s.SetProperty(u => u.PreferredLang, value), ct);
        if (updated == 0) throw new UnauthorizedException();
        return new PreferredLanguageDto(value);
    }

    /// <summary>
    /// Un idioma opcional que llega en un alta o una edición (usuario, chofer, acceso al portal, compañía, cliente): vacío o ausente → null (no lo
    /// dieron; vale el de la compañía); «es»/«en» sin importar mayúsculas ni espacios → normalizado; cualquier otro → 400
    /// <see cref="PreferredLanguageRules.InvalidMessage"/> (bilingüe) en <paramref name="field"/>.
    /// </summary>
    public static string? Optional(string? lang, string field)
    {
        if (string.IsNullOrWhiteSpace(lang)) return null;
        return PreferredLanguageRules.Normalize(lang) ?? throw new ValidationException(field, PreferredLanguageRules.InvalidMessage);
    }

    /// <summary>El idioma de la compañía (Tenant.DefaultLangCode); «es» si no hay compañía o no tiene uno válido. Sin filtros: sirve desde cualquier compañía.</summary>
    public static async Task<string> OfTenantAsync(TeikemDbContext db, int? tenantId, CancellationToken ct)
        => await TenantLangOrNullAsync(db, tenantId, ct) ?? PreferredLanguageRules.Spanish;

    /// <summary>
    /// El idioma con que nace una persona (usuario del personal, de integración, chofer, acceso al portal): el que se dio (<paramref name="explicitLang"/>,
    /// ya validado con <see cref="Optional"/>); si no, el del cliente (<paramref name="clientId"/>, para el portal: Client.NoticeLang); si no, el de la
    /// compañía (<paramref name="tenantId"/>); si no, «es».
    /// </summary>
    public static async Task<string> ForNewPersonAsync(TeikemDbContext db, string? explicitLang, int? tenantId, int? clientId, CancellationToken ct)
    {
        if (PreferredLanguageRules.Normalize(explicitLang) is string given) return given;
        if (clientId is int cid)
        {
            var client = await db.Clients.IgnoreQueryFilters().AsNoTracking().Where(c => c.ClientId == cid).Select(c => new { c.NoticeLang, c.TenantId }).FirstOrDefaultAsync(ct);
            if (PreferredLanguageRules.Normalize(client?.NoticeLang) is string clientLang) return clientLang;
            tenantId ??= client?.TenantId;
        }
        return await OfTenantAsync(db, tenantId, ct);
    }

    /// <summary>
    /// Al iniciar sesión (o renovarla): devuelve el idioma guardado de la persona. La columna ya nunca está vacía (NOT NULL DEFAULT 'es', decisión de Luis
    /// del 2026-12-02); si por un dato inconsistente no tuviera un idioma válido, se le pone el de la compañía de la sesión (<paramref name="tenantId"/>, o
    /// su compañía predeterminada); si no, el de la petición (X-Lang, ?lang= o Accept-Language, solo si la petición lo trae); si no, «es». Nunca pisa
    /// un idioma válido. El usuario en memoria se iguala sin quedar marcado como modificado.
    /// </summary>
    public static async Task<string> EnsureAsync(TeikemDbContext db, ITenantContext tenant, ApplicationUser user, int? tenantId, CancellationToken ct)
    {
        if (PreferredLanguageRules.Normalize(user.PreferredLang) is string current) return current;
        var lang = await TenantLangOrNullAsync(db, tenantId ?? user.DefaultTenantId, ct)
            ?? (tenant.LangFromRequest ? PreferredLanguageRules.Normalize(tenant.Lang) : null)
            ?? PreferredLanguageRules.Spanish;
        var userId = user.Id;
        await db.Users.IgnoreQueryFilters().Where(u => u.Id == userId && u.PreferredLang != PreferredLanguageRules.Spanish && u.PreferredLang != PreferredLanguageRules.English)
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.PreferredLang, lang), ct);
        var saved = PreferredLanguageRules.Normalize(await db.Users.IgnoreQueryFilters().AsNoTracking().Where(u => u.Id == userId).Select(u => u.PreferredLang).FirstOrDefaultAsync(ct)) ?? lang;
        SyncTracked(db, user, saved);
        return saved;
    }

    private static async Task<string?> TenantLangOrNullAsync(TeikemDbContext db, int? tenantId, CancellationToken ct)
    {
        if (tenantId is not int tid) return null;
        var lang = await db.Tenants.IgnoreQueryFilters().AsNoTracking().Where(t => t.TenantId == tid).Select(t => t.DefaultLangCode).FirstOrDefaultAsync(ct);
        return PreferredLanguageRules.Normalize(lang);
    }

    /// <summary>Iguala la propiedad del usuario en memoria con lo guardado sin marcarla como modificada (un SaveChanges posterior no la vuelve a escribir).</summary>
    private static void SyncTracked(TeikemDbContext db, ApplicationUser user, string value)
    {
        var entry = db.Entry(user);
        if (entry.State == EntityState.Detached) { user.PreferredLang = value; return; }
        var property = entry.Property(u => u.PreferredLang);
        property.CurrentValue = value;
        property.OriginalValue = value;
        property.IsModified = false;
    }
}
