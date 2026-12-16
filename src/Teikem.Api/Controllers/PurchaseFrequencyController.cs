using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Teikem.Api.Auth;
using Teikem.Domain.Constants;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Services;

namespace Teikem.Api.Controllers;

/// <summary>
/// 2026-12-15 (requerimiento 14 del plan de ventas y rutas) — frecuencia de compra del cliente (ventana de 3, 6 o 12 meses; 6 por omisión): por cliente (en su ficha),
/// por lote (varios clientes a la vez: el informe diario de visitas) y el listado de Análisis de ventas. Módulo Órdenes de venta. Por cliente y por lote basta con ver
/// ventas (sales.view) o el Análisis de ventas: la frecuencia es del CLIENTE (todas sus órdenes). El listado pide el Análisis de ventas y, sin sales.viewall, solo trae
/// los clientes del usuario. El TenantId sale de la sesión; un cliente de otra compañía da 404.
/// </summary>
[ApiController]
[Route("api/v1")]
[Authorize]
[RequireModule(ModuleKeys.SalesOrders)]
public sealed class PurchaseFrequencyController(PurchaseFrequencyService frequency) : ControllerBase
{
    private const string SeeClientSales = PermissionCatalog.SalesView + "|" + PermissionCatalog.SalesAnalysisView + "|" + PermissionCatalog.SalesAnalysisManage;
    private const string Analysis = PermissionCatalog.SalesAnalysisView + "|" + PermissionCatalog.SalesAnalysisManage;

    /// <summary>La frecuencia de compra de un cliente (months 3, 6 o 12). 400 ventana inválida; 404 cliente que no es de la compañía.</summary>
    [HttpGet("clients/{publicId:guid}/purchase-frequency"), RequirePermission(SeeClientSales)]
    [ProducesResponseType(typeof(ClientPurchaseFrequencyDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<ClientPurchaseFrequencyDto> ForClient(Guid publicId, [FromQuery] int? months, CancellationToken ct) => frequency.ForClientAsync(publicId, months, ct);

    /// <summary>La frecuencia de varios clientes {clientIds: [publicId…] (1 a 500), months?}. 400 sin clientes, más de 500 o ventana inválida.</summary>
    [HttpPost("sales-analysis/purchase-frequency"), RequirePermission(SeeClientSales)]
    [ProducesResponseType(typeof(PurchaseFrequencyBatchDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public Task<PurchaseFrequencyBatchDto> ForClients([FromBody] PurchaseFrequencyBatchRequest req, CancellationToken ct) => frequency.ForClientsAsync(req, ct);

    /// <summary>
    /// Listado de Análisis de ventas: los clientes activos con alguna compra, los que llevan más días sin comprar primero (months 3, 6 o 12; salesRouteId filtra por
    /// ruta de venta). Sin sales.viewall, solo los clientes del usuario (restricted true). 400 ventana inválida.
    /// </summary>
    [HttpGet("sales-analysis/purchase-frequency"), RequirePermission(Analysis)]
    [ProducesResponseType(typeof(PurchaseFrequencyBatchDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public Task<PurchaseFrequencyBatchDto> List([FromQuery] int? months, [FromQuery] int? salesRouteId, CancellationToken ct) => frequency.ListAsync(months, salesRouteId, ct);
}
