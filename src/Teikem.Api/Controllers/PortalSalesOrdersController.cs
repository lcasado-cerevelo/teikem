using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Teikem.Api.Auth;
using Teikem.Domain.Constants;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Services;

namespace Teikem.Api.Controllers;

/// <summary>
/// Lote 255 — «Mis pedidos»: las órdenes de venta del cliente en su portal (solo lectura). Es del portal de TODAS las compañías que tengan el módulo de órdenes de venta (SALES_ORDERS) además del portal (CLIENT_PORTAL).
/// La sesión del portal (claims tid + cid) limita todo a su cliente; una sesión del staff no entra (<c>PortalScopeMiddleware</c>) y el consignatario con acceso propio tampoco. Sin permisos propios: cualquier rol del cliente las ve, también «solo lectura».
/// </summary>
[ApiController]
[Route("api/v1/portal/sales-orders")]
[Authorize]
[RequireModule(ModuleKeys.ClientPortal)]
public sealed class PortalSalesOrdersController(PortalSalesOrderService orders) : ControllerBase
{
    /// <summary>
    /// Mis pedidos (solo los del cliente de la sesión, sin borradores): buscador (número del pedido, SKU o nombre de un producto), estatus (REQUESTED, PARTIAL, SHIPPED, CANCELLED), desde y hasta (fecha del pedido, inclusive) y orden
    /// (<c>sort</c> = date, number, status o total; <c>desc</c> por omisión). Máximo 100 por página.
    /// </summary>
    [HttpGet, RequireModule(ModuleKeys.SalesOrders)]
    public Task<PagedResult<PortalSalesOrderListItemDto>> List([FromQuery] string? search, [FromQuery] string? status, [FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] string? sort,
        [FromQuery] bool desc = true, [FromQuery] int skip = 0, [FromQuery] int take = 0, CancellationToken ct = default) => orders.ListAsync(search, status, from, to, sort, desc, skip, take, ct);

    /// <summary>Un pedido mío con sus líneas (pedido, despachado y por despachar), totales, historial de estatus y facturas emitidas; 404 si es de otro cliente, es un borrador o no existe (igual respuesta).</summary>
    [HttpGet("{publicId:guid}"), RequireModule(ModuleKeys.SalesOrders)]
    public Task<PortalSalesOrderDto> Get(Guid publicId, CancellationToken ct) => orders.GetAsync(publicId, ct);
}
