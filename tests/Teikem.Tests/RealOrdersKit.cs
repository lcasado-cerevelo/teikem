using System.Data.Common;
using System.Text;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 249 (pruebas que faltaban) — compuerta de carreras. Un scope la lleva y el interceptor de comandos la consulta ANTES de ejecutar cada comando SQL: cada regla
/// (texto del comando → acción) se dispara UNA vez. Sirve para dos cosas deterministas: (1) PAUSAR una petición justo antes de su candado (después de que planeó y
/// antes de que lea lo bloqueado), mientras la prueba hace pasar a otra petición completa, y (2) hacer FALLAR un comando concreto a medio camino para ver que la
/// transacción real lo deshace todo. Sin reglas no hace nada.
/// </summary>
public sealed class RaceGate
{
    private readonly List<(Func<string, bool> When, Func<Task> Do)> _rules = new();
    private readonly object _lock = new();

    public void On(Func<string, bool> when, Func<Task> action)
    {
        lock (_lock) _rules.Add((when, action));
    }

    internal async Task BeforeCommandAsync(string sql)
    {
        Func<Task>? action = null;
        lock (_lock)
        {
            var i = _rules.FindIndex(r => r.When(sql));
            if (i >= 0) { action = _rules[i].Do; _rules.RemoveAt(i); }
        }
        if (action is not null) await action();
    }

    /// <summary>El candado de la cabecera de una orden de venta (SELECT … FROM dbo.SalesOrder WITH (UPDLOCK…).</summary>
    public static bool HeaderLock(string sql) => sql.Contains("dbo.SalesOrder WITH (UPDLOCK", StringComparison.Ordinal);

    /// <summary>El candado de una recolección.</summary>
    public static bool BatchLock(string sql) => sql.Contains("dbo.PickBatch WITH (UPDLOCK", StringComparison.Ordinal);

    /// <summary>El UPDATE final de la modificación (guarda AfterJson): ya pasaron la reapertura, la reversa y las operaciones.</summary>
    public static bool FinalChangeUpdate(string sql)
        => sql.Contains("UPDATE ", StringComparison.Ordinal) && sql.Contains("SalesOrderChange]", StringComparison.Ordinal) && sql.Contains("[AfterJson]", StringComparison.Ordinal);
}

/// <summary>Una pausa: <see cref="Reached"/> se cumple cuando la petición llegó al punto; sigue cuando la prueba llama <see cref="Release"/>.</summary>
public sealed class Pause
{
    private readonly TaskCompletionSource _reached = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly TaskCompletionSource _release = new(TaskCreationOptions.RunContinuationsAsynchronously);
    public Task Reached => _reached.Task.WaitAsync(TimeSpan.FromSeconds(60));
    public Func<Task> Action => async () => { _reached.TrySetResult(); await _release.Task.WaitAsync(TimeSpan.FromSeconds(120)); };
    public void Release() => _release.TrySetResult();
}

public sealed class RaceGateInterceptor(RaceGate gate) : DbCommandInterceptor
{
    public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result,
        CancellationToken cancellationToken = default)
    {
        await gate.BeforeCommandAsync(command.CommandText);
        return result;
    }

    public override async ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(DbCommand command, CommandEventData eventData, InterceptionResult<int> result,
        CancellationToken cancellationToken = default)
    {
        await gate.BeforeCommandAsync(command.CommandText);
        return result;
    }

    public override async ValueTask<InterceptionResult<object>> ScalarExecutingAsync(DbCommand command, CommandEventData eventData, InterceptionResult<object> result,
        CancellationToken cancellationToken = default)
    {
        await gate.BeforeCommandAsync(command.CommandText);
        return result;
    }
}

/// <summary>Lo común de las pruebas de SQL real de la modificación: pedir, despachar, empacar, registrar y leer el estado completo desde SQL.</summary>
public static class RealOrdersKit
{
    public const string AuthorizedBy = "María López";
    public const string Reason = "El cliente pidió el cambio por teléfono.";

    public static async Task<SalesOrderDto> OrderAsync(this RealWorld w, params (int ProductIndex, decimal Qty)[] lines)
    {
        await using var s = w.Scope();
        var svc = s.Get<SalesOrderService>();
        var draft = await svc.CreateAsync(new SalesOrderRequest(w.WarehousePublicId, w.ClientPublicId, ConsigneePublicId: w.ConsigneePublicId,
            Lines: lines.Select(l => new SalesOrderLineRequest(w.Products[l.ProductIndex].PublicId, l.Qty)).ToList(), DeliveryMode: SalesDeliveryModes.Delivery), default);
        return await svc.RequestAsync(draft.PublicId, null, default);
    }

    /// <summary>Una orden en BORRADOR (sin solicitar). <paramref name="owner"/> = de quién es (quien la capturó); sin él, del usuario del mundo.</summary>
    public static async Task<SalesOrderDto> DraftAsync(this RealWorld w, int productIndex, decimal qty, int? owner = null)
    {
        await using var s = w.Scope();
        var draft = await s.Get<SalesOrderService>().CreateAsync(new SalesOrderRequest(w.WarehousePublicId, w.ClientPublicId, ConsigneePublicId: w.ConsigneePublicId,
            Lines: new[] { new SalesOrderLineRequest(w.Products[productIndex].PublicId, qty) }, DeliveryMode: SalesDeliveryModes.Delivery), default);
        if (owner is int user) await w.OwnedByAsync(draft.PublicId, user);
        return draft;
    }

    /// <summary>2026-12-30: la orden pasa a ser de esa persona (como si la hubiera capturado): la de otro vendedor solo se edita con sales.editothers y firmando.</summary>
    public static Task OwnedByAsync(this RealWorld w, Guid order, int user)
        => w.ExecAsync($"UPDATE dbo.SalesOrder SET CreatedBy = {user}, RequestedBy = {user} WHERE PublicId = '{order}'");

    /// <summary>2026-12-30: una firma vigente de esa persona para editar esa orden (el flujo con la contraseña lo cubre SalesEditOthersSqlTests).</summary>
    public static Task SignedByAsync(this RealWorld w, Guid order, int user) => w.ExecAsync($"""
        INSERT dbo.SalesOrderEditSignature (TenantId, SalesOrderId, UserId, SignedAtUtc, ExpiresAtUtc)
        SELECT TenantId, SalesOrderId, {user}, SYSUTCDATETIME(), DATEADD(MINUTE, 15, SYSUTCDATETIME()) FROM dbo.SalesOrder WHERE PublicId = '{order}'
        """);

    public static async Task<SalesOrderDto> GetAsync(this RealWorld w, Guid order)
    {
        await using var s = w.Scope();
        return await s.Get<SalesOrderService>().GetAsync(order, default);
    }

    /// <summary>Despacha (recolecta) <paramref name="qty"/> de una línea en su propia petición.</summary>
    public static async Task<SalesDispatchResultDto> DispatchAsync(this RealWorld w, Guid order, int lineId, decimal qty)
    {
        await using var s = w.Scope();
        return await DispatchAsync(s, order, lineId, qty);
    }

    public static Task<SalesDispatchResultDto> DispatchAsync(RealScope s, Guid order, int lineId, decimal qty)
        => s.Get<SalesOrderService>().DispatchAsync(order, new SalesDispatchRequest(new[] { new SalesDispatchLineRequest(lineId, qty) }), default);

    /// <summary>Empaca una recolección suelta (la entrega real: crea el envío y lo enlaza con la orden de venta).</summary>
    public static async Task PackAsync(this RealWorld w, Guid order, Guid batch)
    {
        await using var s = w.Scope();
        await PackAsync(s, order, batch);
    }

    public static async Task PackAsync(RealScope s, Guid order, Guid batch)
    {
        try { await s.Get<SalesDeliveryService>().CreateAsync(order, new SalesDeliveryRequest(batch, EmptyShipment()), default); }
        catch (Teikem.Infrastructure.Exceptions.ValidationException ex) when (ex.Errors is not null && !ex.Errors.ContainsKey("zz"))
        {
            throw new InvalidOperationException("Validación del empaque: " + string.Join("; ", ex.Errors.Select(e => e.Key + " = " + string.Join(",", e.Value))), ex);
        }
    }

    /// <summary>La solicitud de envío mínima: el cliente y el consignatario salen de la orden de venta.</summary>
    public static OrderCreateRequest EmptyShipment() => new(null, null, null, null, "STANDARD", null, new List<OrderPackageLineRequest> { new("BOX", "Caja de medicamentos", 1) }, null, null, null, null, null, null, null);

    /// <summary>Empaca una maestra completa (un solo envío).</summary>
    public static async Task<PickGroupPackResultDto> PackGroupAsync(this RealWorld w, Guid group)
    {
        await using var s = w.Scope();
        return await s.Get<PickGroupService>().PackAsync(group, new PickBatchPackRequest(EmptyShipment() with { ClientPublicId = w.ClientPublicId, ConsigneeLocationPublicId = w.ConsigneePublicId }), default);
    }

    /// <summary>Une una recolección con otra de la misma orden: nace la maestra (con las dos).</summary>
    public static async Task<PickGroupDto> JoinAsync(this RealWorld w, Guid batch, Guid target)
    {
        await using var s = w.Scope();
        return await s.Get<PickGroupService>().JoinOrderShipmentAsync(batch, new PickBatchJoinOrderRequest(target), default);
    }

    public static SalesOrderChangeRequest Req(bool reopen = false, params SalesOrderChangeLineOp[] ops)
        => new(ops, AuthorizedBy, "Compras", null, SalesChangeChannels.Phone, null, Reason, ReopenPack: reopen ? true : null);

    public static SalesOrderChangeLineOp Qty(int lineId, decimal qty) => new(ChangeOpKinds.Qty, lineId, Quantity: qty);

    public static async Task<SalesOrderChangeDto> ModifyAsync(this RealWorld w, Guid order, SalesOrderChangeRequest req)
    {
        await using var s = w.Scope();
        return await s.Get<SalesOrderChangeService>().CreateAsync(order, req, default);
    }

    /// <summary>El disparador de facturación de la compañía (ON_DISPATCH | ON_DELIVERY | ON_REQUEST), directo en SQL.</summary>
    public static async Task SetTriggerAsync(this RealWorld w, string trigger)
        => await ExecAsync(w, $"UPDATE dbo.Tenant SET SalesBillingTrigger = N'{trigger}' WHERE TenantId = {w.TenantId}");

    public static async Task ExecAsync(this RealWorld w, string sql)
    {
        await using var c = new SqlConnection(w.ConnectionString);
        await c.OpenAsync();
        await using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        await cmd.ExecuteNonQueryAsync();
    }

    public static async Task<T> ScalarAsync<T>(this RealWorld w, string sql)
    {
        await using var c = new SqlConnection(w.ConnectionString);
        await c.OpenAsync();
        await using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        var v = await cmd.ExecuteScalarAsync();
        return v is null or DBNull ? default! : (T)Convert.ChangeType(v, Nullable.GetUnderlyingType(typeof(T)) ?? typeof(T));
    }

    /// <summary>Otra persona de la compañía (para la segunda aprobación: quien registró no puede aprobar su propia modificación).</summary>
    public static async Task<int> AddUserAsync(this RealWorld w, string name)
        => await w.ScalarAsync<int>($"""
            INSERT dbo.AspNetUsers (UserName, NormalizedUserName, Email, NormalizedEmail, EmailConfirmed, PasswordHash, SecurityStamp, ConcurrencyStamp, PhoneNumberConfirmed,
                TwoFactorEnabled, LockoutEnabled, AccessFailedCount, FullName, DefaultTenantId, IsActive, CreatedAtUtc, IsPlatformAdmin, OnboardingRequired, MustChangePassword, LockoutLevel)
            OUTPUT INSERTED.Id
            VALUES (N'{name}{w.TenantId}', N'{name.ToUpperInvariant()}{w.TenantId}', N'{name}{w.TenantId}@pruebas.invalid', N'{name.ToUpperInvariant()}{w.TenantId}@PRUEBAS.INVALID', 1, N'x', N'x', N'x', 0, 0, 0, 0,
                N'{name}', {w.TenantId}, 1, SYSUTCDATETIME(), 0, 0, 0, 0)
            """);

    /// <summary>Una falla simulada: la regla de la compuerta que la lanza al llegar al comando.</summary>
    public static Func<Task> Boom() => async () => { await Task.Yield(); throw new InvalidOperationException(BoomMessage); };
    public const string BoomMessage = "falla simulada por la prueba";

    /// <summary>¿Alguna excepción de la cadena es la falla simulada?</summary>
    public static bool IsBoom(Exception ex) { for (Exception? e = ex; e is not null; e = e.InnerException) if (e.Message == BoomMessage) return true; return false; }

    /// <summary>Lectura sucia (READ UNCOMMITTED) desde otra conexión: lo que otra transacción abierta ya escribió sin confirmar.</summary>
    public static Task<T> DirtyAsync<T>(this RealWorld w, string sql) => w.ScalarAsync<T>("SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED; " + sql);

    public static async Task<T> ScopedAsync<T>(this RealWorld w, Func<RealScope, Task<T>> action)
    {
        await using var s = w.Scope();
        return await action(s);
    }

    public static Task<int> CountAsync(this RealWorld w, string table, string? where = null)
        => w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.{table} WHERE TenantId = {w.TenantId}" + (where is null ? "" : " AND " + where));

    /// <summary>
    /// TODO el estado que una modificación (o un despacho, empaque o factura) toca, leído por SQL y ordenado, sin fechas ni identificadores nuevos por azar: cabeceras, líneas,
    /// reservas, saldos, recolecciones y sus líneas, envíos, maestras y los conteos de Kárdex, historial de estatus, modificaciones, facturas y órdenes. Dos fotos
    /// iguales = no cambió NADA.
    /// </summary>
    public static async Task<string> StateAsync(this RealWorld w)
    {
        var t = w.TenantId;
        var sb = new StringBuilder();
        await using var c = new SqlConnection(w.ConnectionString);
        await c.OpenAsync();
        async Task Dump(string title, string sql)
        {
            sb.AppendLine("## " + title);
            await using var cmd = c.CreateCommand();
            cmd.CommandText = sql;
            await using var r = await cmd.ExecuteReaderAsync();
            while (await r.ReadAsync())
            {
                for (var i = 0; i < r.FieldCount; i++) sb.Append(r.IsDBNull(i) ? "∅" : Convert.ToString(r.GetValue(i), System.Globalization.CultureInfo.InvariantCulture)).Append('|');
                sb.AppendLine();
            }
        }
        await Dump("orders", $"SELECT SalesOrderId, StatusCodeId, Subtotal, TaxAmount, ShippingCharge, ShippingInvoiced FROM dbo.SalesOrder WHERE TenantId = {t} ORDER BY SalesOrderId");
        await Dump("lines", $"SELECT SalesOrderLineId, SalesOrderId, [LineNo], ProductId, QtyOrdered, QtyReserved, QtyBackordered, QtyShipped, QtyInvoiced, QtyReturned, IsClosed, UnitPrice, TaxRatePct, TaxAmount FROM dbo.SalesOrderLine WHERE TenantId = {t} ORDER BY SalesOrderLineId");
        await Dump("reservations", $"SELECT r.SalesOrderLineId, r.WarehouseBinId, r.Quantity FROM dbo.SalesOrderReservation r JOIN dbo.SalesOrderLine l ON l.SalesOrderLineId = r.SalesOrderLineId WHERE l.TenantId = {t} ORDER BY r.SalesOrderLineId, r.WarehouseBinId, r.Quantity");
        await Dump("stock", $"SELECT ProductId, WarehouseBinId, QtyOnHand, QtyReserved FROM dbo.StockBalance WHERE TenantId = {t} ORDER BY ProductId, WarehouseBinId");
        await Dump("batches", $"SELECT PickBatchId, StatusCodeId, IsActive, TransportOrderId, PickGroupId, ClientInvoiceNumber FROM dbo.PickBatch WHERE TenantId = {t} ORDER BY PickBatchId");
        await Dump("batchlines", $"SELECT bl.PickBatchId, bl.SalesOrderLineId, bl.Quantity, CASE WHEN bl.ReversalTxnId IS NULL THEN 0 ELSE 1 END FROM dbo.PickBatchLine bl JOIN dbo.PickBatch b ON b.PickBatchId = bl.PickBatchId WHERE b.TenantId = {t} ORDER BY bl.PickBatchLineId");
        await Dump("shipments", $"SELECT TransportOrderId, IsActive, StatusCodeId, OrderNumber, PackBatchNumber, SalesOrderId FROM dbo.TransportOrder WHERE TenantId = {t} ORDER BY TransportOrderId");
        await Dump("groups", $"SELECT PickGroupId, IsActive, TransportOrderId, Number FROM dbo.PickGroup WHERE TenantId = {t} ORDER BY PickGroupId");
        await Dump("changes", $"SELECT SalesOrderChangeId, SalesOrderId, ChangeNo, Kind, StatusCodeId, IsPending, DecidedBy, CreditOverride, AdditionSalesOrderId, TotalAfter FROM dbo.SalesOrderChange WHERE TenantId = {t} ORDER BY SalesOrderChangeId");
        await Dump("counts", $"""
            SELECT (SELECT COUNT(*) FROM dbo.InventoryTransaction WHERE TenantId = {t}),
                   (SELECT COUNT(*) FROM dbo.EntityStatusHistory WHERE TenantId = {t}),
                   (SELECT COUNT(*) FROM dbo.SalesOrderChange WHERE TenantId = {t}),
                   (SELECT COUNT(*) FROM dbo.SalesOrder WHERE TenantId = {t}),
                   (SELECT COUNT(*) FROM dbo.Invoice WHERE TenantId = {t}),
                   (SELECT COUNT(*) FROM dbo.TransportOrder WHERE TenantId = {t})
            """);
        return sb.ToString();
    }

    /// <summary>
    /// Las invariantes del inventario y las órdenes, leídas por SQL: la reserva de cada línea = sus filas de reserva; la reserva de cada saldo = sus filas de reserva;
    /// lo despachado de cada línea = lo que llevan sus recolecciones activas (sin lo revertido); lo que hay en mano = lo inicial menos lo que llevan las recolecciones
    /// activas; nada negativo; cantidad pedida ≥ 0.
    /// </summary>
    public static async Task AssertInvariantsAsync(this RealWorld w, decimal initialStockPerProduct)
    {
        var t = w.TenantId;
        Assert.Equal(0, await w.ScalarAsync<int>($"""
            SELECT COUNT(*) FROM dbo.SalesOrderLine l WHERE l.TenantId = {t}
              AND l.QtyReserved <> ISNULL((SELECT SUM(r.Quantity) FROM dbo.SalesOrderReservation r WHERE r.SalesOrderLineId = l.SalesOrderLineId), 0)
            """));
        Assert.Equal(0, await w.ScalarAsync<int>($"""
            SELECT COUNT(*) FROM dbo.SalesOrderLine l WHERE l.TenantId = {t}
              AND l.QtyShipped <> ISNULL((SELECT SUM(bl.Quantity) FROM dbo.PickBatchLine bl JOIN dbo.PickBatch b ON b.PickBatchId = bl.PickBatchId
                                          WHERE bl.SalesOrderLineId = l.SalesOrderLineId AND b.IsActive = 1 AND bl.ReversalTxnId IS NULL), 0)
            """));
        Assert.Equal(0, await w.ScalarAsync<int>($"""
            SELECT COUNT(*) FROM dbo.StockBalance s WHERE s.TenantId = {t}
              AND s.QtyReserved <> ISNULL((SELECT SUM(r.Quantity) FROM dbo.SalesOrderReservation r JOIN dbo.SalesOrderLine l ON l.SalesOrderLineId = r.SalesOrderLineId
                                           WHERE l.ProductId = s.ProductId AND r.WarehouseBinId = s.WarehouseBinId), 0)
            """));
        Assert.Equal(0, await w.ScalarAsync<int>($"""
            SELECT COUNT(*) FROM dbo.StockBalance s WHERE s.TenantId = {t}
              AND s.QtyOnHand <> {initialStockPerProduct.ToString(System.Globalization.CultureInfo.InvariantCulture)}
                  - ISNULL((SELECT SUM(bl.Quantity) FROM dbo.PickBatchLine bl JOIN dbo.PickBatch b ON b.PickBatchId = bl.PickBatchId
                            WHERE bl.ProductId = s.ProductId AND b.IsActive = 1 AND bl.ReversalTxnId IS NULL), 0)
            """));
        Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.StockBalance WHERE TenantId = {t} AND (QtyOnHand < 0 OR QtyReserved < 0 OR QtyReserved > QtyOnHand)"));
        Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.SalesOrderLine WHERE TenantId = {t} AND (QtyReserved < 0 OR QtyBackordered < 0 OR QtyShipped < 0 OR QtyOrdered < 0 OR QtyInvoiced > QtyShipped AND QtyInvoiced > QtyOrdered)"));
    }
}
