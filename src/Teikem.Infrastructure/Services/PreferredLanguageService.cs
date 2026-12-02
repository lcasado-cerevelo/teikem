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
/// Lo cambia la propia persona con el selector de idioma (PUT /api/v1/me/language, cualquier sesión: personal, portal, chofer y aparatos) y se llena
/// solo al iniciar sesión si estaba vacío (<see cref="RememberIfEmptyAsync"/>). En pantalla manda siempre lo elegido en el navegador (decisión de Luis,
/// 2026-12-02): esta columna sirve para lo que la persona lee sin tener la pantalla abierta (correos, avisos) y para arrancar en una computadora nueva.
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
    /// Al iniciar sesión (o renovarla): si la persona no tiene idioma guardado y la petición trae uno (X-Lang, ?lang= o Accept-Language), se guarda ese.
    /// Nunca pisa una elección previa (el UPDATE solo toca la fila si sigue vacía, aunque otra petición la haya llenado en el mismo instante). Devuelve el
    /// idioma que quedó guardado (null si sigue sin elegir). El usuario en memoria se iguala sin quedar marcado como modificado.
    /// </summary>
    public static async Task<string?> RememberIfEmptyAsync(TeikemDbContext db, ITenantContext tenant, ApplicationUser user, CancellationToken ct)
    {
        if (PreferredLanguageRules.Normalize(user.PreferredLang) is string current) return current;
        if (!tenant.LangFromRequest || PreferredLanguageRules.Normalize(tenant.Lang) is not string lang) return null;
        var userId = user.Id;
        await db.Users.IgnoreQueryFilters().Where(u => u.Id == userId && u.PreferredLang == null).ExecuteUpdateAsync(s => s.SetProperty(u => u.PreferredLang, lang), ct);
        var saved = await db.Users.IgnoreQueryFilters().AsNoTracking().Where(u => u.Id == userId).Select(u => u.PreferredLang).FirstOrDefaultAsync(ct);
        SyncTracked(db, user, saved);
        return PreferredLanguageRules.Normalize(saved);
    }

    /// <summary>Iguala la propiedad del usuario en memoria con lo guardado sin marcarla como modificada (un SaveChanges posterior no la vuelve a escribir).</summary>
    private static void SyncTracked(TeikemDbContext db, ApplicationUser user, string? value)
    {
        var entry = db.Entry(user);
        if (entry.State == EntityState.Detached) { user.PreferredLang = value; return; }
        var property = entry.Property(u => u.PreferredLang);
        property.CurrentValue = value;
        property.OriginalValue = value;
        property.IsModified = false;
    }
}
