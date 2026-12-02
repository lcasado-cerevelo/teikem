using Teikem.Infrastructure.Localization;
using Xunit;

namespace Teikem.Tests.Localization;

/// <summary>
/// Prueba de arquitectura (plan de mensajes bilingües, sección 5): cada mensaje al usuario que el código puede lanzar o devolver
/// tiene su versión en inglés en <c>Localization/en/*.json</c>. Una excepción nueva con un texto sin traducir hace fallar esta prueba:
/// la traducción se agrega en el archivo del módulo (llave = el español exacto, marcadores {0}, {1}… iguales).
/// </summary>
public sealed class MessageCoverageTests
{
    [Fact]
    public void Every_harvested_message_has_an_english_version()
    {
        var localizer = new MessageLocalizer();
        var missing = MessageHarvester.Harvest()
            .Where(m => !localizer.HasTranslation(m.Template))
            .GroupBy(m => m.Module).OrderBy(g => g.Key, StringComparer.Ordinal).ToList();
        var report = string.Join(Environment.NewLine, missing.Select(g =>
            $"{g.Key}: {g.Count()} sin traducir, p. ej.:{Environment.NewLine}" + string.Join(Environment.NewLine, g.Take(5).Select(m => $"    «{m.Template}» ({m.Origins[0].File}:{m.Origins[0].Line})"))));
        Assert.True(missing.Count == 0,
            $"Mensajes sin versión en inglés ({missing.Sum(g => g.Count())}). Agréguelos a src/Teikem.Infrastructure/Localization/en/<modulo>.json:{Environment.NewLine}{report}");
    }

    [Fact]
    public void The_dictionary_has_no_duplicate_keys_nor_ambiguous_templates()
    {
        var localizer = new MessageLocalizer();
        Assert.Empty(localizer.DuplicateKeys);
        Assert.Empty(localizer.FindAmbiguities());
    }

    [Fact]
    public void Placeholders_match_between_spanish_and_english()
    {
        var localizer = new MessageLocalizer();
        var bad = new List<string>();
        foreach (var key in localizer.Keys)
        {
            var en = localizer.Localize(key, "en");
            if (Holes(key) != Holes(en)) bad.Add($"«{key}» → «{en}»");
        }
        Assert.True(bad.Count == 0, "Marcadores distintos entre español e inglés:" + Environment.NewLine + string.Join(Environment.NewLine, bad.Take(30)));
    }

    private static string Holes(string text)
        => string.Join(",", System.Text.RegularExpressions.Regex.Matches(text, @"\{\d+\}").Select(m => m.Value).OrderBy(x => x, StringComparer.Ordinal));
}
