using System.Text.RegularExpressions;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 250 — ningún documento de la compañía se queda fuera de su configuración de numeración: en Teikem.Infrastructure nadie dibuja un número
/// con una constante de patrón (<c>*.NumberPattern*</c>, <c>PackBatchPattern</c>, <c>AssemblyPattern</c>…), con <c>WmsNumbering</c>,
/// <c>TripPlanningRules.FormatCode</c>, <c>NumberingRules.Resolve</c> ni <c>NumberFormat.Resolve</c>, ni consume el contador de un documento
/// de la compañía con <c>NextAsync</c>: todo pasa por <c>INumberSequenceService.NextNumberAsync</c>.
/// Lista blanca (con su motivo):
/// - <c>NumberSequenceService.cs</c>, <c>NumberPatternProvider.cs</c> y <c>TenantNumberingService.cs</c>: el servicio de numeración, el patrón
///   vigente y su configuración (leen la fábrica del catálogo de dominio <c>NumberDocumentCatalog</c>, la única fuente de los patrones);
/// - <c>ClientService.cs</c>, <c>OrderService.cs</c>, <c>ReappearedOrderService.cs</c>, <c>ReturnOrderService.cs</c> y
///   <c>OrderImportService.cs</c>: la numeración POR CLIENTE de la orden de envío (ORDER/INVOICE/PACKAGE, ficha del cliente), que se mueve en
///   el lote C. Aun ellos no pueden dibujar el empaque (PACKBATCH) a mano.
/// </summary>
public class NumberingArchitectureTests
{
    private static readonly string[] Allowed =
    [
        "NumberSequenceService.cs", "NumberPatternProvider.cs", "TenantNumberingService.cs",
        "ClientService.cs", "OrderService.cs", "ReappearedOrderService.cs", "ReturnOrderService.cs", "OrderImportService.cs",
    ];

    /// <summary>Constantes de patrón y formateadores de fábrica (no confundir con INumberPatternProvider / NumberPatternSetting / NumberPatternCache).</summary>
    private static readonly Regex PatternUse = new(
        @"\.NumberPattern\w*\b|\bNumberPatternOf\b|\bPackBatchPattern\b|\b(Assembly|Disassembly|Receipt|CycleCount|CrossDock|PurchaseOrder|Rental|RentalReturn|ManualIssue|MultiAdjust)Pattern\b"
        + @"|\bconst\s+string\s+\w*NumberPattern\w*\b|\bWmsNumbering\.|\bTripPlanningRules\.FormatCode\b|\bNumberingRules\.Resolve\s*\(|\bNumberFormat\.Resolve\s*\(|\bClaimRules\.NumberOf\b",
        RegexOptions.Compiled);

    /// <summary>NextAsync con la clave de un documento de la compañía (las únicas permitidas son ORDER, INVOICE y PACKAGE, por cliente).</summary>
    private static readonly Regex CompanyCounterUse = new(
        @"\bNextAsync\s*\(\s*(NumberKinds\.(?!Order\b|Invoice\b|Package\b)\w+|\w+Codes\.\w*NumberKind\w*|NumberDocumentCatalog\.\w+|""[A-Z]+"")",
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
        Assert.DoesNotMatch(CompanyCounterUse, "await sequences.NextAsync(NumberKinds.Order, orderSeqClient, ct2)");
        Assert.DoesNotMatch(PatternUse, "INumberPatternProvider patterns, NumberPatternSetting setting, NumberPatternCache.Key(1)");
    }
}
