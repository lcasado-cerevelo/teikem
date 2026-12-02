using System.Text.RegularExpressions;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 250 — ningún documento de la compañía se queda fuera de su configuración de numeración: en Teikem.Infrastructure nadie dibuja un número
/// con una constante de patrón (<c>*.NumberPattern*</c>, <c>PackBatchPattern</c>, <c>AssemblyPattern</c>…), con <c>WmsNumbering</c>,
/// <c>TripPlanningRules.FormatCode</c>, <c>NumberingRules.Resolve</c>/<c>ResolveChecked</c> ni <c>NumberFormat.Resolve</c>, ni consume un
/// contador con <c>NextAsync</c>: todo pasa por <c>INumberSequenceService.NextNumberAsync</c>.
/// Lista blanca (con su motivo): <c>NumberSequenceService.cs</c>, <c>NumberPatternProvider.cs</c> y <c>TenantNumberingService.cs</c>: el
/// servicio de numeración, el patrón vigente y su configuración (leen la fábrica del catálogo de dominio <c>NumberDocumentCatalog</c>, la
/// única fuente de los patrones).
/// Lote 252: los números POR CLIENTE de la orden de envío (ORDER/INVOICE/PACKAGE) también pasan por <c>NextNumberAsync</c> (formato propio
/// del cliente o patrón de la compañía): <c>ClientService.cs</c>, <c>OrderService.cs</c>, <c>ReappearedOrderService.cs</c>,
/// <c>ReturnOrderService.cs</c> y <c>OrderImportService.cs</c> salieron de la lista blanca.
/// </summary>
public class NumberingArchitectureTests
{
    private static readonly string[] Allowed =
    [
        "NumberSequenceService.cs", "NumberPatternProvider.cs", "TenantNumberingService.cs",
    ];

    /// <summary>Constantes de patrón y formateadores de fábrica (no confundir con INumberPatternProvider / NumberPatternSetting / NumberPatternCache).</summary>
    private static readonly Regex PatternUse = new(
        @"\.NumberPattern\w*\b|\bNumberPatternOf\b|\bPackBatchPattern\b|\b(Assembly|Disassembly|Receipt|CycleCount|CrossDock|PurchaseOrder|Rental|RentalReturn|ManualIssue|MultiAdjust)Pattern\b"
        + @"|\bconst\s+string\s+\w*NumberPattern\w*\b|\bWmsNumbering\.|\bTripPlanningRules\.FormatCode\b|\bNumberingRules\.Resolve(Checked)?\s*\(|\bNumberFormat\.Resolve\s*\(|\bClaimRules\.NumberOf\b",
        RegexOptions.Compiled);

    /// <summary>NextAsync con la clave de cualquier documento (Lote 252: tampoco ORDER, INVOICE ni PACKAGE, que ahora pasan por NextNumberAsync).</summary>
    private static readonly Regex CompanyCounterUse = new(
        @"\bNextAsync\s*\(\s*(NumberKinds\.\w+|\w+Codes\.\w*NumberKind\w*|NumberDocumentCatalog\.\w+|""[A-Z]+""|collision\.Kind)",
        RegexOptions.Compiled);

    private static IEnumerable<string> InfrastructureFiles()
    {
        var dir = Path.Combine(TripCatalogTests.RepoRoot(), "src", "Teikem.Infrastructure");
        var sep = Path.DirectorySeparatorChar;
        return Directory.EnumerateFiles(dir, "*.cs", SearchOption.AllDirectories)
            .Where(f => !f.Contains($"{sep}obj{sep}", StringComparison.Ordinal) && !f.Contains($"{sep}bin{sep}", StringComparison.Ordinal));
    }

    /// <summary>El código sin comentarios (los comentarios pueden nombrar los patrones de fábrica).</summary>
    private static string Code(string file)
    {
        var text = File.ReadAllText(file);
        text = Regex.Replace(text, @"/\*.*?\*/", string.Empty, RegexOptions.Singleline);
        return string.Join("\n", text.Split('\n').Select(l => { var i = l.IndexOf("//", StringComparison.Ordinal); return i >= 0 ? l[..i] : l; }));
    }

    [Fact]
    public void No_service_draws_a_company_number_with_a_pattern_constant()
    {
        var offenders = InfrastructureFiles()
            .Where(f => !Allowed.Contains(Path.GetFileName(f)))
            .SelectMany(f => PatternUse.Matches(Code(f)).Select(m => $"{Path.GetFileName(f)}: {m.Value}"))
            .OrderBy(x => x, StringComparer.Ordinal).ToList();
        Assert.True(offenders.Count == 0, "Número de la compañía dibujado fuera de NextNumberAsync: " + string.Join(", ", offenders));
    }

    [Fact]
    public void No_service_consumes_a_company_counter_with_next_async()
    {
        var offenders = InfrastructureFiles()
            .Where(f => Path.GetFileName(f) != "NumberSequenceService.cs")
            .SelectMany(f => CompanyCounterUse.Matches(Code(f)).Select(m => $"{Path.GetFileName(f)}: {m.Value}"))
            .OrderBy(x => x, StringComparer.Ordinal).ToList();
        Assert.True(offenders.Count == 0, "Contador de un documento de la compañía consumido sin NextNumberAsync: " + string.Join(", ", offenders));
    }

    [Fact]
    public void The_whitelisted_per_client_services_do_not_draw_the_pack_number_by_hand()
    {
        foreach (var name in new[] { "OrderService.cs", "ReappearedOrderService.cs", "ReturnOrderService.cs", "OrderImportService.cs", "ClientService.cs" })
        {
            var file = InfrastructureFiles().Single(f => Path.GetFileName(f) == name);
            var code = Code(file);
            Assert.DoesNotContain("PackBatchPattern", code);
            Assert.DoesNotMatch(@"NextAsync\s*\(\s*NumberKinds\.PackBatch", code);
            Assert.DoesNotMatch(@"(ResolveAuto|Auto)\s*\(\s*NumberKinds\.PackBatch", code);
        }
    }

    [Fact]
    public void The_rules_themselves_catch_a_direct_use()
    {
        // la prueba no es de mentira: estas líneas típicas de antes del lote las detecta
        Assert.Matches(PatternUse, "Number = NumberFormat.Resolve(SalesCodes.NumberPattern, seq),");
        Assert.Matches(PatternUse, "Number = NumberingRules.Resolve(NumberingRules.PackBatchPattern, seq),");
        Assert.Matches(PatternUse, "Number = WmsNumbering.Format(NumberKinds.Rental, seq),");
        Assert.Matches(PatternUse, "Code = TripPlanningRules.FormatCode(spec.PlanDate, seq),");
        Assert.Matches(PatternUse, "public const string NumberPattern = \"XD-#####\";");
        Assert.Matches(PatternUse, "Number = NumberFormat.Resolve(NumberPattern, seq)");
        Assert.Matches(CompanyCounterUse, "var seq = await numbers.NextAsync(NumberKinds.Receipt, null, ct2);");
        Assert.Matches(CompanyCounterUse, "var seq = await numbers.NextAsync(SalesCodes.NumberKind, null, ct2);");
        // Lote 252: los números por cliente tampoco se consumen con NextAsync (antes estaba permitido) ni se dibujan con ResolveChecked
        Assert.Matches(CompanyCounterUse, "await sequences.NextAsync(NumberKinds.Order, orderSeqClient, ct2)");
        Assert.Matches(CompanyCounterUse, "await sequences.NextAsync(NumberKinds.Package, packageSeqClient, ct)");
        Assert.Matches(CompanyCounterUse, "else await sequences.NextAsync(collision.Kind, NumberingRules.ScopeClientId(collision.Kind, client.ClientId), ct);");
        Assert.Matches(PatternUse, "try { return NumberingRules.ResolveChecked(kind, NumberingRules.EffectivePattern(kind, settings), seq); }");
        Assert.DoesNotMatch(CompanyCounterUse, "await sequences.NextNumberAsync(NumberKinds.Order, NumberContext.ForClientNumber(1, \"AX\", null, \"\"), ct2)");
        Assert.DoesNotMatch(PatternUse, "INumberPatternProvider patterns, NumberPatternSetting setting, NumberPatternCache.Key(1)");
    }
}
