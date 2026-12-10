using System.Reflection;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 265 — reglas puras de lo que la pistola recibe para despachar por orden: el lugar de cada orden en el tablero (la misma regla de la web, numerada desde 1) y que los campos
/// nuevos de los contratos del aparato van AL FINAL y opcionales (un aparato o un servidor de antes siguen funcionando).
/// </summary>
public sealed class Lote265DispatchRulesTests
{
    private static readonly DateOnly D9 = new(2026, 12, 9);
    private static readonly DateTime At = new(2026, 12, 9, 14, 0, 0, DateTimeKind.Utc);

    [Fact]
    public void Ranks_follow_the_board_order_from_one()
    {
        var ranks = SalesDispatchBoardRules.Ranks(new (int, SalesDispatchBoardKey)[]
        {
            (1, new SalesDispatchBoardKey(false, D9.AddDays(1), At, "OV-00001")),   // mañana
            (2, new SalesDispatchBoardKey(false, D9, At.AddMinutes(5), "OV-00002")),
            (3, new SalesDispatchBoardKey(true, D9.AddDays(1), At, "OV-00003")),    // urgente: primero aunque salga mañana
            (4, new SalesDispatchBoardKey(false, D9, At, "OV-00004")),              // misma fecha, solicitada antes
            (5, new SalesDispatchBoardKey(false, null, null, "OV-00005")),          // sin día (de antes del lote): primero entre las no urgentes
            (6, new SalesDispatchBoardKey(false, D9, At, "OV-00000")),              // empate total: el número decide
        });
        Assert.Equal(new[] { 3, 5, 6, 4, 2, 1 }, ranks.OrderBy(r => r.Value).Select(r => r.Key).ToArray());
        Assert.Equal(Enumerable.Range(1, 6), ranks.Values.OrderBy(v => v));
    }

    [Fact]
    public void Ranks_count_a_repeated_id_once_and_an_empty_list_is_empty()
    {
        var ranks = SalesDispatchBoardRules.Ranks(new (int, SalesDispatchBoardKey)[]
        {
            (7, new SalesDispatchBoardKey(false, D9, At, "OV-7")),
            (7, new SalesDispatchBoardKey(true, D9, At, "OV-7")),
            (8, new SalesDispatchBoardKey(false, D9, At, "OV-8")),
        });
        Assert.Equal(new Dictionary<int, int> { [7] = 1, [8] = 2 }, ranks);
        Assert.Empty(SalesDispatchBoardRules.Ranks(Array.Empty<(int, SalesDispatchBoardKey)>()));
    }

    [Fact]
    public void The_new_device_fields_go_last_and_are_optional()
    {
        static string[] Last(Type t, int n) => t.GetConstructors().Single().GetParameters().TakeLast(n).Select(p => p.HasDefaultValue ? p.Name! : "!" + p.Name).ToArray();
        // Lote 269: ReceiptBackdateDays va después (también al final y con valor por omisión)
        Assert.Equal(new[] { "SalesDispatchMode", "ReceiptBackdateDays" }, Last(typeof(DeviceEnrolledDto), 2));
        Assert.Equal(new[] { "SalesDispatchMode", "ReceiptBackdateDays" }, Last(typeof(DeviceHeartbeatDto), 2));
        Assert.Equal(new[] { "IsUrgent", "AwaitingClientApproval", "DispatchZoneCode", "ZoneGroupCode", "DispatchDate", "BoardRank", "DispatchDocumentNumber" },
            Last(typeof(SyncSalesOrderDto), 7));
        var dto = new SyncSalesOrderDto(1, Guid.NewGuid(), "OV-1", Guid.NewGuid(), "C", null, "REQUESTED", null, null, true, Array.Empty<SyncSalesOrderLineDto>());
        Assert.Equal(((string?)null, (string?)null, (DateOnly?)null, (int?)null, (string?)null), (dto.DispatchZoneCode, dto.ZoneGroupCode, dto.DispatchDate, dto.BoardRank, dto.DispatchDocumentNumber));
        Assert.Null(typeof(DeviceHeartbeatDto).GetProperty("SalesDispatchMode", BindingFlags.Public | BindingFlags.Instance)!.GetValue(new DeviceHeartbeatDto(true, null, null, DateTime.UtcNow)));
    }
}
