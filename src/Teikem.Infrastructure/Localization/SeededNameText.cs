using Teikem.Domain.Analytics;
using Teikem.Domain.Constants;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Seeding;

namespace Teikem.Infrastructure.Localization;

/// <summary>
/// Mensajes bilingües F5 (K1, plan §6.2-7) — nombres de las vistas, indicadores y gráficos que la plataforma siembra en cada compañía
/// (<see cref="SystemAnalyticsSeeder"/>). La base NO cambia: <c>Name</c> sigue guardado en español (lo usan como llave el resembrado, las
/// correcciones por nombre y constantes como <see cref="SystemAnalyticsSeeder.MovementsByTypeReportName"/>) y se TRADUCE AL MOSTRARLO al idioma
/// de la petición, solo en la capa de presentación (DTO, Pulso, correo del informe).
/// <para>Se traduce únicamente lo sembrado y sin cambios: un elemento de sistema (<c>IsSystem</c>) o un gráfico de la compañía con clave de
/// siembra (<see cref="ChartDefinition.SeedKey"/>) que conserva EXACTO el nombre con que se sembró; y solo si el diccionario
/// (<c>Localization/en/nombres-analisis.json</c> y los demás) tiene esa frase exacta. Lo que una persona creó o renombró se muestra tal cual.</para>
/// </summary>
public static class SeededNameText
{
    /// <summary>Nombre con que se sembró cada gráfico de la compañía (por su clave de siembra).</summary>
    private static readonly IReadOnlyDictionary<string, string> SeededChartNames = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        [ChartSeedKeys.InventoryValue] = SystemAnalyticsSeeder.InventoryValueChartName,
        [ChartSeedKeys.MovementsByType] = SystemAnalyticsSeeder.MovementsByTypeChartName,
    };

    /// <summary>¿El nombre guardado es el que sembró la plataforma? (de sistema, o gráfico de la compañía sin renombrar).</summary>
    public static bool IsSeeded(bool isSystem, string? seedKey, string? name)
        => isSystem || (seedKey is not null && SeededChartNames.TryGetValue(seedKey, out var seeded) && string.Equals(seeded, name, StringComparison.Ordinal));

    public static bool IsSeeded(ReportDefinition r) => r.IsSystem;

    public static bool IsSeeded(AnalyticsDefinitionBase d) => IsSeeded(d.IsSystem, (d as ChartDefinition)?.SeedKey, d.Name);

    /// <summary>
    /// El nombre en el idioma pedido. Sin traductor, en español, si no es sembrado o si el diccionario no tiene la frase EXACTA, el nombre tal cual
    /// (no se usa la coincidencia por plantillas: un nombre nunca se traduce a medias).
    /// </summary>
    public static string Show(this IMessageLocalizer? localizer, string name, bool seeded, string? lang)
    {
        if (!seeded || localizer is null || string.IsNullOrEmpty(name) || !MessageLocalizer.IsEnglish(lang)) return name;
        return localizer.HasTranslation(name) ? localizer.Localize(name, MessageLocalizer.English) : name;
    }

    public static string ShowName(this IMessageLocalizer? localizer, ReportDefinition r, string? lang) => localizer.Show(r.Name, IsSeeded(r), lang);

    public static string ShowName(this IMessageLocalizer? localizer, AnalyticsDefinitionBase d, string? lang) => localizer.Show(d.Name, IsSeeded(d), lang);

    /// <summary>
    /// Al GUARDAR un elemento editable (un gráfico de la compañía sembrado): si la pantalla devuelve el nombre traducido que se le mostró, el nombre
    /// no cambió y se conserva el guardado en español (así abrir y guardar en inglés no lo renombra ni le quita la traducción). Devuelve el
    /// nombre a guardar.
    /// </summary>
    public static string KeepStoredIfShown(this IMessageLocalizer? localizer, string stored, bool seeded, string requested, string? lang)
    {
        var shown = localizer.Show(stored, seeded, lang);
        return !string.Equals(shown, stored, StringComparison.Ordinal) && string.Equals(requested, shown, StringComparison.Ordinal) ? stored : requested;
    }
}
