using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Teikem.Api.Auth;
using Teikem.Domain.Constants;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Services;

namespace Teikem.Api.Controllers;

/// <summary>
/// Lote 266 — pedido de venta SIN CONEXIÓN en la app del vendedor (docs/lote266-267-268-diseno.md). Exige el módulo SALES_ORDERS y LOS DOS permisos sales.create y
/// sales.offline (sin uno → 403 de la política, sin cuerpo; módulo apagado → 403 «El módulo 'SALES_ORDERS' no está habilitado para esta compañía.»).
/// <para>Descarga COMPLETA por generación (sin since): la app pide meta y luego clients, products y prices página por página (cursor = nextCursor de la respuesta
/// anterior, opaco; take ≤ 500, más → 400 «El máximo por página es 500.»; un cursor que no salió de aquí → 400 «El cursor no es válido.») y stock; solo al completar
/// todo reemplaza la generación anterior. Los precios llegan ya resueltos por el servidor.</para>
/// <para>Subida: POST orders con 1 a 20 pedidos, modo CHECK (borrador y motivos; sin reservar, sin solicitar, sin correo) o SUBMIT (con la confirmación del Lote 261:
/// solicita, reserva y el correo de la orden sale una sola vez). Responde 200 con un resultado por pedido; repetir el envío con la misma clave y revisión no duplica.
/// El teléfono NO manda Idempotency-Key a este endpoint (la idempotencia es por pedido).</para>
/// </summary>
[ApiController]
[Route("api/v1/sync/sales")]
[Authorize]
[RequireModule(ModuleKeys.SalesOrders)]
[RequirePermission(PermissionCatalog.SalesCreate)]
public sealed class SalesOfflineSyncController(SalesOfflineSyncService sync, SalesOfflinePushService push) : ControllerBase
{
    /// <summary>
    /// Lo que la app necesita antes de bajar lo demás: hora del servidor y de la generación, horas que vale la descarga (y cuándo avisar), si hay fotos, la confirmación
    /// del envío de la compañía (Lote 261), formas de pago y términos, almacenes (el principal marcado), consignatarios compartidos, permisos útiles, cómo se armó la
    /// cartera (ROUTE | ALL) y los conteos para la barra de progreso.
    /// </summary>
    [HttpGet("meta"), RequirePermission(PermissionCatalog.SalesOffline)]
    public Task<SalesOfflineMetaDto> Meta(CancellationToken ct) => sync.MetaAsync(ct);

    /// <summary>
    /// La cartera del vendedor (clientes de sus rutas como titular o apoyo vigente y los que lo tienen de preferido; sin ninguno, todos los activos hasta 3 000) con
    /// estatus, término de pago, firma exigida, exención de IVU, cadena, dirección física, consignatarios propios, crédito, vencido y formas de pago del Lote 260.
    /// </summary>
    [HttpGet("clients"), RequirePermission(PermissionCatalog.SalesOffline)]
    public Task<SyncPage<SyncSalesClientDto>> Clients([FromQuery] string? cursor, [FromQuery] int take = SyncRules.DefaultTake, CancellationToken ct = default)
        => sync.ClientsAsync(cursor, take, ct);

    /// <summary>Los productos vendibles con el precio general ya resuelto, la oferta que los presenta, la foto y la tasa de IVU.</summary>
    [HttpGet("products"), RequirePermission(PermissionCatalog.SalesOffline)]
    public Task<SyncPage<SyncSalesProductDto>> Products([FromQuery] string? cursor, [FromQuery] int take = SyncRules.DefaultTake, CancellationToken ct = default)
        => sync.ProductsAsync(cursor, take, ct);

    /// <summary>
    /// Las excepciones de precio por cliente frente al precio general (lista del cliente o de su cadena, oferta solo para él, kits que no se le venden), ya resueltas
    /// con las mismas reglas que el catálogo del pedido. El precio de un cliente = su renglón aquí o, si no tiene, el de products.
    /// </summary>
    [HttpGet("prices"), RequirePermission(PermissionCatalog.SalesOffline)]
    public Task<SyncPage<SyncSalesPriceDto>> Prices([FromQuery] string? cursor, [FromQuery] int take = SyncRules.DefaultTake, CancellationToken ct = default)
        => sync.PricesAsync(cursor, take, ct);

    /// <summary>Lo disponible para vender por producto y almacén: lo mismo que GET /sales-orders/stock.</summary>
    [HttpGet("stock"), RequirePermission(PermissionCatalog.SalesOffline)]
    public Task<SalesStockDto> Stock(CancellationToken ct) => sync.StockAsync(ct);

    /// <summary>
    /// Sube de 1 a 20 pedidos tomados sin conexión. mode = CHECK | SUBMIT; con SUBMIT, auth = {authMethod, password, mfaCode} (una sola confirmación para todo el envío).
    /// 400 con los mensajes de validación del lote (modo, cantidad, clave, revisión, fecha de captura) o de la confirmación (authMethod, password, mfaCode); 403
    /// aal2_required si la sesión no tiene una verificación reciente. Si no, 200 con un resultado por pedido (ACCEPTED, AWAITING_AUTHORIZATION, CHECKED,
    /// NEEDS_ATTENTION con sus motivos, CANCELLED o DISCARDED).
    /// </summary>
    [HttpPost("orders"), RequirePermission(PermissionCatalog.SalesOffline), RequestSizeLimit(32 * 1024 * 1024)]
    public Task<SalesOfflinePushResultDto> Orders([FromBody] SalesOfflinePushRequest req, CancellationToken ct)
        => push.PushAsync(req, long.TryParse(User.FindFirst(TeikemClaims.SessionId)?.Value, out var s) ? s : 0, ct);
}
