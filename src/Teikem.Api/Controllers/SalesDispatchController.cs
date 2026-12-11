using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Teikem.Api.Auth;
using Teikem.Domain.Constants;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Services;

namespace Teikem.Api.Controllers;

/// <summary>
/// Lote 264 — despacho por orden: el tablero («Sale hoy», «Sale después» y «Despachados» con un mismo filtro) y el documento de despacho DSP-##### de cada orden.
/// Módulo SALES_ORDERS en toda la clase y WMS_LOTSERIAL en cada acción (sin uno de los dos, 403 module_disabled). Permisos: la entrada de Recolección y empaque
/// («pickbatches.view», en la clase) Y sales.view en cada acción (403 sin cualquiera de los dos). Sin permiso nuevo. El tenant sale siempre del token.
/// </summary>
[ApiController]
[Route("api/v1/sales-dispatch")]
[Authorize]
[RequireModule(ModuleKeys.SalesOrders)]
[RequirePermission(SalesDispatchController.MenuPermission)]
public sealed class SalesDispatchController(SalesDispatchService dispatch) : ControllerBase
{
    /// <summary>Permiso de acceso del menú de Recolección y empaque (Lote 185): el tablero vive ahí.</summary>
    public const string MenuPermission = "pickbatches.view";

    /// <summary>
    /// El tablero de despacho por orden. warehousePublicId (404 si no es de la compañía), search (número de la orden, nombre o número del cliente, nombre del
    /// consignatario), zoneGroupIds / zoneIds / noZone (a dónde va: uno solo, cualquiera de ellos), urgentOnly, y from/to = días locales de «Despachados» (por
    /// omisión hoy; 400 al revés o de más de 366 días); skip/take paginan «Despachados» (take máx. 200). Hoy y Después traen todas las abiertas que pasan el filtro.
    /// </summary>
    [HttpGet("board"), RequireModule(ModuleKeys.WmsLotSerial), RequirePermission(PermissionCatalog.SalesView)]
    [ProducesResponseType(typeof(SalesDispatchBoardDto), StatusCodes.Status200OK), ProducesResponseType(StatusCodes.Status400BadRequest), ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<SalesDispatchBoardDto> Board([FromQuery] Guid? warehousePublicId, [FromQuery] string? search, [FromQuery(Name = "zoneGroupIds")] int[]? zoneGroupIds,
        [FromQuery(Name = "zoneIds")] int[]? zoneIds, [FromQuery] bool noZone, [FromQuery] bool urgentOnly, [FromQuery] DateOnly? from, [FromQuery] DateOnly? to,
        [FromQuery] int skip, [FromQuery] int take, [FromQuery] string? dispatchedSearch, CancellationToken ct)
        => dispatch.BoardAsync(warehousePublicId, search, zoneGroupIds, zoneIds, noZone, urgentOnly, from, to, skip, take, ct, dispatchedSearch);

    /// <summary>
    /// Imprimir documentos de despacho: { orderPublicIds: [1..100] } → el contenido de cada uno, en el orden pedido. El número DSP-##### se asigna en la primera
    /// impresión (una vez por orden) y cada impresión sube printCount. 400 «Indique al menos una orden.» / «Se pueden imprimir como máximo 100 documentos a la vez.»;
    /// 404 si una orden no es de la compañía; 422 «La orden {número} no está solicitada: no tiene documento de despacho.» (borrador o cancelada).
    /// </summary>
    [HttpPost("documents"), RequireModule(ModuleKeys.WmsLotSerial), RequirePermission(PermissionCatalog.SalesView)]
    [ProducesResponseType(typeof(IReadOnlyList<SalesDispatchDocumentDto>), StatusCodes.Status200OK), ProducesResponseType(StatusCodes.Status400BadRequest),
     ProducesResponseType(StatusCodes.Status404NotFound), ProducesResponseType(StatusCodes.Status422UnprocessableEntity)]
    public Task<IReadOnlyList<SalesDispatchDocumentDto>> Documents([FromBody] SalesDispatchDocumentsRequest? req, CancellationToken ct) => dispatch.PrintAsync(req, ct);
}
