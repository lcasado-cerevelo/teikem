using System.Text.RegularExpressions;
using Teikem.Domain.Wms;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// El modal «Ajuste de inventario» de la web no ofrece los motivos que solo asigna el sistema (<c>SYSTEM_RESERVED_REASONS</c> en
/// web-app/src/features/warehouse/adjustmentReasons.ts, espejo de <see cref="AdjustmentRules.SystemReasons"/>). Si el servidor agrega uno y la web
/// no, el usuario lo elige y recibe un 400 («El motivo … lo asigna el sistema.»): pasó con PHYSICAL_COUNT, KIT_ASSEMBLY y KIT_DISASSEMBLY (2026-12-04).
/// </summary>
public sealed class SystemReasonsMirrorTests
{
    [Fact]
    public void The_web_list_of_system_reasons_is_the_same_as_the_servers()
    {
        var ruta = Path.Combine(TripCatalogTests.RepoRoot(), "web-app", "src", "features", "warehouse", "adjustmentReasons.ts");
        var ts = File.ReadAllText(ruta);
        var bloque = Regex.Match(ts, @"SYSTEM_RESERVED_REASONS[^=]*=\s*new Set\(\[(?<c>.*?)\]\)", RegexOptions.Singleline);
        Assert.True(bloque.Success, "No encuentro SYSTEM_RESERVED_REASONS en adjustmentReasons.ts.");
        var web = Regex.Matches(bloque.Groups["c"].Value, @"'([A-Z_]+)'").Select(m => m.Groups[1].Value).ToHashSet(StringComparer.Ordinal);
        var servidor = AdjustmentRules.SystemReasons.ToHashSet(StringComparer.Ordinal);
        Assert.True(servidor.SetEquals(web),
            $"Motivos reservados distintos. Faltan en la web: [{string.Join(", ", servidor.Except(web))}]. Sobran en la web: [{string.Join(", ", web.Except(servidor))}].");
    }
}