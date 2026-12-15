using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Persistence.Scripts;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-15 (requerimiento 11 del plan de ventas y rutas) — medio del pedido: la regla pura que normaliza el código, la sección idempotente de update.sql (columna,
/// catálogo con es/en) y que el contrato lo lleve sin mover los campos de antes.
/// </summary>
public sealed class SalesOrderMediumTests
{
    private const string Marker = "2026-12-15 — Medio del pedido";

    private static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección «Medio del pedido» en logistica-db-update.sql.");
        var start = sql.LastIndexOf("/* ----", at, StringComparison.Ordinal);
        var next = sql.IndexOf("\n/* ----", at, StringComparison.Ordinal);
        return next < 0 ? sql[start..] : sql[start..next];
    }

    [Theory]
    [InlineData("IN_PERSON", "IN_PERSON")]
    [InlineData(" phone ", "PHONE")]
    [InlineData("message", "MESSAGE")]
    [InlineData("Email", "EMAIL")]
    [InlineData("OTHER", "OTHER")]
    public void A_known_code_is_normalized(string raw, string expected)
    {
        var (given, code, error) = SalesOrderMediums.Normalize(raw);
        Assert.True(given);
        Assert.Equal(expected, code);
        Assert.Null(error);
    }

    [Fact]
    public void Null_means_no_change_and_empty_means_clear()
    {
        Assert.Equal((false, (string?)null, (string?)null), SalesOrderMediums.Normalize(null));
        Assert.Equal((true, (string?)null, (string?)null), SalesOrderMediums.Normalize(""));
        Assert.Equal((true, (string?)null, (string?)null), SalesOrderMediums.Normalize("   "));
    }

    [Theory]
    [InlineData("FAX")]
    [InlineData("WHATSAPP")]
    [InlineData("IN PERSON")]
    public void An_unknown_code_is_rejected_with_the_exact_message(string raw)
    {
        var (given, code, error) = SalesOrderMediums.Normalize(raw);
        Assert.True(given);
        Assert.Null(code);
        Assert.Equal("El medio del pedido no es válido: use IN_PERSON, PHONE, MESSAGE, EMAIL u OTHER.", error);
    }

    [Fact]
    public void The_catalog_has_the_five_mediums_in_order()
        => Assert.Equal(new[] { "IN_PERSON", "PHONE", "MESSAGE", "EMAIL", "OTHER" }, SalesOrderMediums.All);

    [Fact]
    public void The_section_adds_the_column_and_seeds_the_catalog_idempotently()
    {
        var code = Section();
        Assert.Contains("IF COL_LENGTH(N'dbo.SalesOrder', N'OrderMediumLookupId') IS NULL", code);
        Assert.Contains("ADD OrderMediumLookupId INT NULL CONSTRAINT FK_SalesOrder_OrderMedium REFERENCES dbo.LookupCode(LookupCodeId);", code);
        Assert.Contains("(N'SalesOrderMedium', N'{\"es\":\"Medios del pedido de venta\",\"en\":\"Sales order mediums\"}')", code);
        Assert.Contains("ON t.Entity = N'SalesOrderMedium' AND t.InternalCode = s.Code", code);
        foreach (var c in SalesOrderMediums.All) Assert.Contains($"(N'{c}',", code);
        Assert.Contains("\"es\":\"Visita presencial\"", code);
        Assert.Contains("\"es\":\"Mensaje de texto / WhatsApp\"", code);
        Assert.Equal(2, System.Text.RegularExpressions.Regex.Matches(code, @"WHEN NOT MATCHED THEN").Count);
        foreach (var word in new[] { "DELETE ", "DROP ", "UPDATE dbo.", "WHEN MATCHED" })
            Assert.DoesNotContain(word, code, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void The_request_and_the_terms_carry_the_medium_as_optional_fields()
    {
        var req = new SalesOrderRequest(OrderMedium: "PHONE");
        Assert.Equal("PHONE", req.OrderMedium);
        Assert.Null(new SalesOrderRequest().OrderMedium);
        Assert.Null(new SalesOfflineOrderRequest().OrderMedium);
    }
}
