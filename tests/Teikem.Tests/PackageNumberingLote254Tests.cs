using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Clients;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Domain.Numbering;
using Teikem.Domain.Orders;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Orders;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 254 — el número del paquete no se repite: el formato propio del cliente lleva {client} (obligatorio), el sufijo de los números tecleados
/// lleva guion, un número tecleado repetido dice en qué envío está, y el contador se salta los números que ya están en uso.
/// </summary>
public sealed class PackageNumberingLote254Tests
{
    private static readonly DateTime Now = new(2026, 12, 3, 10, 0, 0);

    [Fact]
    public void The_package_format_must_include_the_client_wildcard()
    {
        Assert.Equal(NumberTemplate.PackageClientRequiredMessage, NumberTemplate.ValidateClientPattern("PQT-#####", Now, NumberKinds.Package));
        Assert.Null(NumberTemplate.ValidateClientPattern("PQT-{client}-#####", Now, NumberKinds.Package));
        Assert.Null(NumberTemplate.ValidateClientPattern("{client}{yy}{MM}-####", Now, NumberKinds.Package));
    }

    [Fact]
    public void The_order_and_invoice_formats_still_reject_the_client_wildcard()
    {
        Assert.Equal(NumberTemplate.ClientPatternClientMessage, NumberTemplate.ValidateClientPattern("ORD-{client}-####", Now, NumberKinds.Order));
        Assert.Equal(NumberTemplate.ClientPatternClientMessage, NumberTemplate.ValidateClientPattern("FCL-{client}-####", Now, NumberKinds.Invoice));
        Assert.Null(NumberTemplate.ValidateClientPattern("ORD-#####", Now, NumberKinds.Order));
        // sin tipo (la vista previa genérica) se comporta como siempre
        Assert.Null(NumberTemplate.ValidateClientPattern("PQT-#####", Now));
    }

    [Fact]
    public void The_package_plan_uses_the_client_code_and_the_clients_own_counter()
    {
        var ctx = NumberContext.ForClientNumber(7, "C1", "PQT-{client}-#####", "");
        var plan = CompanyNumbering.Plan(NumberDocumentCatalog.Package, NumberDocumentCatalog.Package.DefaultPattern, NumberResetPeriods.Never, ctx, Now);
        Assert.True(plan.IsOwnPattern);
        Assert.True(plan.UsesClientCode);
        Assert.Equal(7, plan.Scope.ClientId);
        var n1 = NumberTemplate.Render(plan.Parsed.Tokens, 1, new NumberTemplate.Values(Now, "C1"));
        var n2 = NumberTemplate.Render(plan.Parsed.Tokens, 1, new NumberTemplate.Values(Now, "C2"));
        Assert.Equal("PQT-C1-00001", n1);
        Assert.Equal("PQT-C2-00001", n2);   // dos clientes con el mismo formato no repiten el número
    }

    [Fact]
    public void A_saved_package_format_without_the_client_wildcard_keeps_working()
    {
        var ctx = NumberContext.ForClientNumber(7, "C1", "PQT-#####", "");
        var plan = CompanyNumbering.Plan(NumberDocumentCatalog.Package, NumberDocumentCatalog.Package.DefaultPattern, NumberResetPeriods.Never, ctx, Now);
        Assert.True(plan.IsOwnPattern);
        Assert.False(plan.UsesClientCode);
    }

    [Fact]
    public void The_order_own_format_with_the_client_wildcard_is_still_ignored()
    {
        var ctx = NumberContext.ForClientNumber(7, "C1", "ORD-{client}-#####", "");
        var plan = CompanyNumbering.Plan(NumberDocumentCatalog.Order, NumberDocumentCatalog.Order.DefaultPattern, NumberResetPeriods.Never, ctx, Now);
        Assert.False(plan.IsOwnPattern);
    }

    [Fact]
    public void Typed_numbers_of_a_multi_piece_line_get_a_hyphen_before_the_piece_number()
    {
        Assert.Equal("A", PieceNumbering.FromTyped("A", 1, 1));
        Assert.Equal("A-1", PieceNumbering.FromTyped("A", 1, 11));
        Assert.Equal("A-11", PieceNumbering.FromTyped("A", 11, 11));
        // «A» ×11 ya no choca con un «A1» tecleado en otro envío
        var generated = Enumerable.Range(1, 11).Select(i => PieceNumbering.FromTyped("A", i, 11)).ToList();
        Assert.DoesNotContain("A1", generated);
        Assert.DoesNotContain("A11", generated);
    }

    [Fact]
    public void Every_checked_number_kind_is_a_known_kind()
    {
        foreach (var kind in NumberExistence.CheckedKinds)
            Assert.True(NumberDocumentCatalog.FindAny(kind) is not null, $"«{kind}» no está en el catálogo de documentos");
    }
}

/// <summary>Lote 254 contra SQL Server REAL (se omite sin TEIKEM_TEST_SQLSERVER): números tecleados repetidos y salto de números en uso.</summary>
[Collection(RealOrdersCollection.Name)]
public sealed class PackageNumberingLote254SqlTests(RealOrdersFixture fx)
{
    private static OrderCreateRequest Request(RealWorld w, params OrderPackageLineRequest[] lines)
        => new(w.ClientPublicId, w.ConsigneePublicId, null, null, "STANDARD", null, lines.ToList(), null, null, null, null, null, null, null);

    [SqlServerFact]
    public async Task A_typed_package_number_already_on_another_shipment_says_which_one()
    {
        var w = await fx.NewWorldAsync("L254 tecleado repetido");
        string firstOrder;
        await using (var s = w.Scope())
        {
            var created = await s.Get<OrderService>().CreateAsync(Request(w, new OrderPackageLineRequest("BOX", "Cajas", 3, PackageNumber: "ZZ")), OrderScope.Any, null, default);
            firstOrder = created.OrderNumber;
            var numbers = await s.Db.OrderPieces.AsNoTracking().Select(p => p.PackageNumber).OrderBy(x => x).ToListAsync();
            Assert.Equal(new[] { "ZZ-1", "ZZ-2", "ZZ-3" }, numbers);
        }
        await using (var s = w.Scope())
        {
            var ex = await Assert.ThrowsAsync<ConflictException>(() =>
                s.Get<OrderService>().CreateAsync(Request(w, new OrderPackageLineRequest("BOX", "Cajas", 1, PackageNumber: "ZZ-2")), OrderScope.Any, null, default));
            Assert.Equal(OrderService.PieceNumberInOrderMessage("ZZ-2", firstOrder), ex.Message);
        }
        await using (var s = w.Scope())
        {
            var ex = await Assert.ThrowsAsync<ConflictException>(() =>
                s.Get<OrderService>().CreateAsync(Request(w, new OrderPackageLineRequest("BOX", "Cajas", 1, PackageNumber: "QQ"), new OrderPackageLineRequest("BOX", "Otras", 1, PackageNumber: "QQ")), OrderScope.Any, null, default));
            Assert.Equal(OrderService.PieceNumberRepeatedMessage("QQ"), ex.Message);
        }
    }

    [SqlServerFact]
    public async Task The_counter_skips_a_number_that_is_already_in_use()
    {
        var w = await fx.NewWorldAsync("L254 salto");
        await using (var s = w.Scope())
        {
            var first = await s.Get<OrderService>().CreateAsync(Request(w, new OrderPackageLineRequest("BOX", "Cajas", 1)), OrderScope.Any, null, default);
            Assert.Equal("ORD-00001", first.OrderNumber);
        }
        // el contador se movió hacia atrás (a mano en la base): el siguiente sería ORD-00001, que ya existe
        await using (var c = new SqlConnection(w.ConnectionString))
        {
            await c.OpenAsync();
            await using var cmd = c.CreateCommand();
            cmd.CommandText = "UPDATE dbo.NumberSequence SET NextValue = 1 WHERE TenantId = @t AND Kind = 'ORDER'";
            cmd.Parameters.AddWithValue("@t", w.TenantId);
            Assert.Equal(1, await cmd.ExecuteNonQueryAsync());
        }
        await using (var s = w.Scope())
        {
            var second = await s.Get<OrderService>().CreateAsync(Request(w, new OrderPackageLineRequest("BOX", "Cajas", 1)), OrderScope.Any, null, default);
            Assert.Equal("ORD-00002", second.OrderNumber);   // se saltó el 00001 en vez de fallar
        }
    }

    [SqlServerFact]
    public async Task Two_clients_with_the_same_package_format_never_repeat_a_package_number()
    {
        var w = await fx.NewWorldAsync("L254 dos clientes");
        int c2;
        await using (var s = w.Scope())
        {
            var status = await s.Db.StatusCodes.AsNoTracking().Where(x => x.Entity == StatusDomains.ClientStatus && x.InternalCode == ClientStatuses.Active).Select(x => x.StatusCodeId).SingleAsync();
            var c = new Teikem.Domain.Clients.Client { PublicId = Guid.NewGuid(), TenantId = w.TenantId, Code = "C2", Name = "Cliente C2", StatusCodeId = status, IsActive = true, CreatedAtUtc = DateTime.UtcNow };
            s.Db.Clients.Add(c);
            await s.Db.SaveChangesAsync();
            c2 = c.ClientId;
        }
        async Task<string> Draw(int clientId, string code)
        {
            await using var s = w.Scope();
            var svc = s.Get<INumberSequenceService>();
            return await s.Db.RunInTransactionAsync(ct => svc.NextNumberAsync(NumberKinds.Package, NumberContext.ForClientNumber(clientId, code, "PQT-{client}-####", ""), ct), default);
        }
        Assert.Equal("PQT-C1-0001", await Draw(w.ClientId, "C1"));
        Assert.Equal("PQT-C2-0001", await Draw(c2, "C2"));
        Assert.Equal("PQT-C1-0002", await Draw(w.ClientId, "C1"));
    }
}
