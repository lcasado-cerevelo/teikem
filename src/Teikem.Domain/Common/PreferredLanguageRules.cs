namespace Teikem.Domain.Common;

/// <summary>
/// Mensajes bilingües F2 (docs/plan-mensajes-bilingues.md §6.4): idiomas que el servidor guarda como preferencia de una persona
/// (AspNetUsers.PreferredLang, Driver.PreferredLang; CHECK 'es'/'en' en minúsculas) y la regla de «el primero que sirva».
/// </summary>
public static class PreferredLanguageRules
{
    public const string Spanish = "es";
    public const string English = "en";

    /// <summary>400 de PUT /api/v1/me/language cuando el valor no es «es» ni «en».</summary>
    public const string InvalidMessage = "El idioma debe ser «es» (español) o «en» (inglés).";

    /// <summary>«es»/«en» (sin importar mayúsculas ni espacios) → el código en minúsculas; cualquier otra cosa (vacío, «fr», «en-US») → null.</summary>
    public static string? Normalize(string? lang)
    {
        var l = lang?.Trim().ToLowerInvariant();
        return l is Spanish or English ? l : null;
    }

    /// <summary>El primer candidato válido en orden de prioridad; si ninguno sirve, español (el idioma por omisión del sistema).</summary>
    public static string Pick(params string?[] candidates)
    {
        foreach (var c in candidates)
            if (Normalize(c) is string ok) return ok;
        return Spanish;
    }
}
