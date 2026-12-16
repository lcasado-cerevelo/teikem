using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Teikem.Api.Auth;
using Teikem.Domain.Constants;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Services;

namespace Teikem.Api.Controllers;

/// <summary>
/// Lote 256 — «Análisis de ventas › Ruta del vendedor» (módulo Órdenes de venta), con sales.analysis.view o sales.analysis.manage. Mismo prefijo que
/// <see cref="SalesAnalysisController"/> sin tocarlo (field/* no choca con sus rutas). Fechas «AAAA-MM-DD» en días de la compañía. El TenantId sale de la sesión; una
/// jornada de otra compañía da 404.
/// </summary>
[ApiController]
[Route("api/v1/sales-analysis")]
[Authorize]
[RequireModule(ModuleKeys.SalesOrders)]
public sealed class SalesFieldReportController(SalesFieldReportService report) : ControllerBase
{
    private const string View = PermissionCatalog.SalesAnalysisView + "|" + PermissionCatalog.SalesAnalysisManage;

    /// <summary>
    /// Una fila por jornada del período (por omisión los últimos 7 días; hasta 366) con visitas, clientes, ubicaciones actualizadas, km, minutos en campo, en visitas y
    /// de traslado, y las órdenes de venta del vendedor ese día; más totales y los vendedores para el filtro. userId y salesRouteId filtran.
    /// </summary>
    [HttpGet("field/days"), RequirePermission(View)]
    [ProducesResponseType(typeof(SalesFieldDaysDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public Task<SalesFieldDaysDto> Days([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] int? userId, [FromQuery] int? salesRouteId, CancellationToken ct)
        => report.DaysAsync(from, to, userId, salesRouteId, ct);

    /// <summary>Detalle de una jornada: encabezado, visitas (con duración, distancia, origen, km y minutos desde la anterior, órdenes) y el camino (máx. 1500 puntos).</summary>
    [HttpGet("field/sessions/{publicId:guid}"), RequirePermission(View)]
    [ProducesResponseType(typeof(SalesFieldSessionReportDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<SalesFieldSessionReportDto> Session(Guid publicId, CancellationToken ct) => report.SessionAsync(publicId, ct);

    /// <summary>
    /// 2026-12-15 — las visitas de un vendedor (userId, obligatorio) en un día (date, por omisión hoy) con duración y origen, pedidos ligados y la frecuencia de compra
    /// de cada cliente (months 3, 6 o 12; 6 por omisión). Para el informe diario de visitas. 400 ventana inválida.
    /// </summary>
    [HttpGet("field/day-visits"), RequirePermission(View)]
    [ProducesResponseType(typeof(SalesFieldDayVisitsDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public Task<SalesFieldDayVisitsDto> DayVisits([FromQuery] int userId, [FromQuery] DateOnly? date, [FromQuery] int? months, CancellationToken ct)
        => report.DayVisitsAsync(date, userId, months, ct);

    /// <summary>Cobertura del período: por vendedor, clientes asignados (por su representante), visitados, los que faltan con su última visita.</summary>
    [HttpGet("field/coverage"), RequirePermission(View)]
    [ProducesResponseType(typeof(SalesFieldCoverageDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public Task<SalesFieldCoverageDto> Coverage([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] int? userId, CancellationToken ct)
        => report.CoverageAsync(from, to, userId, ct);
}
