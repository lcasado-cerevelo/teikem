using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Teikem.Api.Auth;
using Teikem.Domain.Constants;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Services;

namespace Teikem.Api.Controllers;

/// <summary>
/// 2026-12-15 (requerimiento 10 del plan de ventas y rutas) — «Mis pedidos» de la app del vendedor (módulo SALES_ORDERS, sales.create): el DUEÑO de la orden (quien la
/// capturó) la cambia o la borra mientras no se haya recolectado, sin sales.modify ni sales.cancel. Regla de propiedad en el servidor (SalesOwnOrderRules): otra
/// persona = 403 «Solo puede cambiar o borrar los pedidos que usted tomó.»; recolectada, facturada o cancelada = 422 con el motivo exacto. La oficina y el
/// supervisor siguen con POST /cancel (sales.cancel) y POST /changes (sales.modify). Lo de otra compañía responde 404.
/// </summary>
[ApiController]
[Route("api/v1/sales-orders/{publicId:guid}")]
[Authorize]
[RequireModule(ModuleKeys.SalesOrders)]
public sealed class SalesOrderOwnController(SalesOrderService sales, SalesOrderChangeService changes) : ControllerBase
{
    /// <summary>Qué hace «Borrar» (DISCARD | CANCEL) y «Editar» (EDIT_DRAFT | MODIFY) con este pedido, o por qué no; las líneas vivas con su paquete y el RowVersion.</summary>
    [HttpGet("own-options"), RequirePermission(PermissionCatalog.SalesCreate)]
    [ProducesResponseType(typeof(SalesOwnOrderOptionsDto), StatusCodes.Status200OK), ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<SalesOwnOrderOptionsDto> Options(Guid publicId, CancellationToken ct) => sales.OwnOptionsAsync(publicId, ct);

    /// <summary>
    /// Borra el pedido propio: borrador vacío → se borra (DELETED); borrador con productos → «Cancelada» (DISCARDED); solicitado sin recolectar → se cancela y se
    /// libera lo reservado (CANCELLED). POST y no DELETE: casi siempre queda la orden cancelada con su historial.
    /// </summary>
    [HttpPost("own-delete"), RequirePermission(PermissionCatalog.SalesCreate)]
    [ProducesResponseType(typeof(SalesOwnDeleteResultDto), StatusCodes.Status200OK), ProducesResponseType(StatusCodes.Status403Forbidden), ProducesResponseType(StatusCodes.Status422UnprocessableEntity)]
    public Task<SalesOwnDeleteResultDto> Delete(Guid publicId, CancellationToken ct) => sales.DeleteOwnAsync(publicId, ct);

    /// <summary>
    /// Cambia el pedido propio ya solicitado (sin recolectar): una modificación del Lote 249 con quién lo pidió en el cliente, cómo y el motivo (sin ellos, 400 con los
    /// mensajes de la modificación). Sin segunda aprobación se aplica en la misma llamada; con ella queda esperando (item.isPending). Nunca reabre empaques.
    /// </summary>
    [HttpPost("own-changes"), RequirePermission(PermissionCatalog.SalesCreate)]
    [ProducesResponseType(typeof(SalesOrderChangeDto), StatusCodes.Status200OK), ProducesResponseType(StatusCodes.Status403Forbidden), ProducesResponseType(StatusCodes.Status422UnprocessableEntity)]
    public Task<SalesOrderChangeDto> Change(Guid publicId, [FromBody] SalesOrderChangeRequest? req, CancellationToken ct) => changes.CreateOwnAsync(publicId, req, ct);
}
