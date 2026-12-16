using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using Teikem.Api.Auth;
using Teikem.Domain.Constants;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Services;

namespace Teikem.Api.Controllers;

/// <summary>
/// 2026-12-15 (requerimientos 1, 12 y 14) — el INFORME DIARIO DE VISITAS en la app del vendedor: el catálogo de lo que se toca, el formulario de cada visita (con
/// los valores iniciales de la última visita a ese cliente), guardarlo como borrador, borrar el registro de una visita, el encabezado del día, el informe del día,
/// someterlo y su PDF. Permiso sales.fieldtrack; módulo Órdenes de venta. Cada vendedor solo ve y toca LO SUYO (una visita ajena o de otra compañía da 404). El
/// usuario y la compañía salen de la sesión. Fechas «AAAA-MM-DD» en días de la compañía.
/// </summary>
[ApiController]
[Route("api/v1/sales-field/visit-report")]
[Authorize]
[RequireModule(ModuleKeys.SalesOrders)]
[RequirePermission(PermissionCatalog.SalesFieldTrack)]
[ProducesResponseType(StatusCodes.Status200OK)]
public sealed class SalesVisitReportController(SalesVisitReportService reports) : ControllerBase
{
    /// <summary>Lo que el formulario ofrece para tocar: acciones, con quién habló, razones de no orden, lugares de la competencia, categorías del inventario y marcas (activas).</summary>
    [HttpGet("catalog")]
    public Task<SalesVisitReportCatalogDto> Catalog(CancellationToken ct) => reports.CatalogAsync(false, ct);

    /// <summary>
    /// El informe del día propio (date, por omisión hoy): resumen calculado, pedidos del día, visitas con lo contestado y lo que les falta, pendientes y el texto
    /// narrativo. months = ventana de la frecuencia de compra (3, 6 o 12; 6 por omisión). 400 ventana inválida.
    /// </summary>
    [HttpGet("")]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public Task<SalesDailyVisitReportDto> Day([FromQuery] DateOnly? date, [FromQuery] int? months, CancellationToken ct) => reports.MyDayAsync(date, months, ct);

    /// <summary>Guarda (borrador) la ruta / pueblos y las acciones para mañana del día {date?, routeNote?, conclusion?}. 400 muy largos; 409 día ya sometido.</summary>
    [HttpPut("day")]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public Task<SalesDailyVisitReportDto> SaveDay([FromBody] SalesDailyVisitReportHeaderRequest req, CancellationToken ct) => reports.SaveHeaderAsync(req, ct);

    /// <summary>
    /// SOMETE el día {date?, routeNote?, conclusion?} y avisa al supervisor. 400 «Quedan visitas por completar (n): clientes.» (errors.visits = PublicId de las
    /// visitas pendientes), día sin visitas ni pedidos o que todavía no llega; 409 ya sometido.
    /// </summary>
    [HttpPost("submit")]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public Task<SalesDailyVisitReportDto> Submit([FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] SalesDailyVisitReportSubmitRequest? req, CancellationToken ct)
        => reports.SubmitAsync(req, ct);

    /// <summary>El PDF del informe del día propio (application/pdf) en el idioma de la petición.</summary>
    [HttpGet("pdf")]
    [ProducesResponseType(typeof(FileContentResult), StatusCodes.Status200OK, "application/pdf")]
    public async Task<IActionResult> Pdf([FromQuery] DateOnly? date, CancellationToken ct)
    {
        var file = await reports.MyPdfAsync(date, ct);
        Response.Headers.CacheControl = "private, no-store";
        return File(file.Content, "application/pdf", file.FileName);
    }

    /// <summary>
    /// El formulario de una visita propia: la visita del día (horas, duración, pedidos, frecuencia de compra), si el día se puede cambiar, lo guardado o los valores
    /// iniciales (ORDER si tiene pedido; con quién habló, inventario y competencia de la última visita), la última visita, los contactos y el pueblo. 404 ajena.
    /// </summary>
    [HttpGet("visits/{visitId:guid}")]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<SalesVisitFormContextDto> Form(Guid visitId, [FromQuery] int? months, CancellationToken ct) => reports.VisitFormAsync(visitId, months, ct);

    /// <summary>
    /// Guarda (borrador, idempotente) el formulario de una visita propia: REEMPLAZA todo lo contestado {actions[], contactRole?, contactName?, noOrderReason?,
    /// followUpDate?, inventory[{categoryId, quantity}], competitors[{place, brandId?, otherName?}], collectionAmount?, note?}. 400 datos inválidos; 404 ajena; 409 sometido.
    /// </summary>
    [HttpPut("visits/{visitId:guid}")]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public Task<SalesVisitFormContextDto> SaveForm(Guid visitId, [FromBody] SalesVisitFormRequest req, CancellationToken ct) => reports.SaveVisitFormAsync(visitId, req, ct);

    /// <summary>Borra el registro de una visita propia (la visita y su formulario quedan inactivos; nunca DELETE). 204; 404 ajena; 409 día sometido o con pedidos ligados.</summary>
    [HttpDelete("visits/{visitId:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> DeleteVisit(Guid visitId, CancellationToken ct)
    {
        await reports.DeleteVisitAsync(visitId, ct);
        return NoContent();
    }

    /// <summary>Lo que se dijo en la última visita a un cliente de la compañía (con quién habló, inventario, competencia): {found, previous}. 404 cliente ajeno.</summary>
    [HttpGet("clients/{clientId:guid}/last")]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<SalesVisitLastDto> Last(Guid clientId, CancellationToken ct) => reports.LastForClientAsync(clientId, ct);
}

/// <summary>
/// 2026-12-15 (requerimiento 1) — el SUPERVISOR: «Análisis de ventas › Informes de visitas» (sales.visitreport.review): la lista por fecha, vendedor y estado, el
/// detalle de un vendedor y día, su PDF y reabrir un sometido con motivo; y la configuración de las categorías del inventario y las marcas de la competencia
/// (sales.analysis.manage). Mismo prefijo que <see cref="SalesAnalysisController"/> sin chocar con sus rutas. El TenantId sale de la sesión; userId es el VENDEDOR
/// que se revisa (de la compañía).
/// </summary>
[ApiController]
[Route("api/v1/sales-analysis")]
[Authorize]
[RequireModule(ModuleKeys.SalesOrders)]
public sealed class SalesVisitReportReviewController(SalesVisitReportService reports) : ControllerBase
{
    private const string Review = PermissionCatalog.SalesVisitReportReview;
    private const string Manage = PermissionCatalog.SalesAnalysisManage;

    /// <summary>
    /// Los informes del período (from/to, por omisión los últimos 7 días; hasta 93): uno por vendedor y día con su estado (DRAFT/SUBMITTED), visitas completas y
    /// pendientes, pedidos y seguimientos; más los vendedores del filtro. userId y status filtran. 400 período o estado inválidos.
    /// </summary>
    [HttpGet("visit-reports"), RequirePermission(Review)]
    [ProducesResponseType(typeof(SalesVisitReportListDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public Task<SalesVisitReportListDto> List([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] int? userId, [FromQuery] string? status, CancellationToken ct)
        => reports.ListAsync(from, to, userId, status, ct);

    /// <summary>El informe de un vendedor (userId) en un día (date, por omisión hoy) con las tres secciones de la plantilla; months = ventana de la frecuencia.</summary>
    [HttpGet("visit-reports/day"), RequirePermission(Review)]
    [ProducesResponseType(typeof(SalesDailyVisitReportDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public Task<SalesDailyVisitReportDto> Day([FromQuery] int userId, [FromQuery] DateOnly? date, [FromQuery] int? months, CancellationToken ct)
        => reports.DayAsync(userId, date, months, ct);

    /// <summary>El PDF del informe de un vendedor en un día (application/pdf).</summary>
    [HttpGet("visit-reports/pdf"), RequirePermission(Review)]
    [ProducesResponseType(typeof(FileContentResult), StatusCodes.Status200OK, "application/pdf")]
    public async Task<IActionResult> Pdf([FromQuery] int userId, [FromQuery] DateOnly? date, CancellationToken ct)
    {
        var file = await reports.PdfAsync(userId, date, ct);
        Response.Headers.CacheControl = "private, no-store";
        return File(file.Content, "application/pdf", file.FileName);
    }

    /// <summary>Reabre el informe sometido {userId, date, reason} (vuelve a borrador y avisa al vendedor). 400 sin motivo; 404 sin informe; 409 no está sometido.</summary>
    [HttpPost("visit-reports/reopen"), RequirePermission(Review)]
    [ProducesResponseType(typeof(SalesDailyVisitReportDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public Task<SalesDailyVisitReportDto> Reopen([FromBody] SalesDailyVisitReportReopenRequest req, CancellationToken ct) => reports.ReopenAsync(req, ct);

    /// <summary>Los catálogos del informe con los dados de baja (para configurarlos o para leer un informe viejo).</summary>
    [HttpGet("visit-report-catalog"), RequirePermission(Review + "|" + Manage)]
    [ProducesResponseType(typeof(SalesVisitReportCatalogDto), StatusCodes.Status200OK)]
    public Task<SalesVisitReportCatalogDto> Catalog(CancellationToken ct) => reports.CatalogAsync(true, ct);

    /// <summary>Nueva categoría del inventario {code, labelEs, labelEn?, sortOrder?}. 400 datos inválidos; 409 código repetido.</summary>
    [HttpPost("visit-report-catalog/inventory-categories"), RequirePermission(Manage)]
    [ProducesResponseType(typeof(SalesVisitInventoryCategoryDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public Task<SalesVisitInventoryCategoryDto> CreateCategory([FromBody] VisitInventoryCategoryCreateRequest req, CancellationToken ct) => reports.CreateCategoryAsync(req, ct);

    /// <summary>Cambia una categoría {code?, labelEs?, labelEn?, sortOrder?, isActive?}. 400; 404; 409 código repetido.</summary>
    [HttpPatch("visit-report-catalog/inventory-categories/{publicId:guid}"), RequirePermission(Manage)]
    [ProducesResponseType(typeof(SalesVisitInventoryCategoryDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public Task<SalesVisitInventoryCategoryDto> UpdateCategory(Guid publicId, [FromBody] VisitInventoryCategoryUpdateRequest req, CancellationToken ct)
        => reports.UpdateCategoryAsync(publicId, req, ct);

    /// <summary>Nueva marca de la competencia {name, sortOrder?}. 400 datos inválidos; 409 nombre repetido.</summary>
    [HttpPost("visit-report-catalog/competitor-brands"), RequirePermission(Manage)]
    [ProducesResponseType(typeof(SalesCompetitorBrandDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public Task<SalesCompetitorBrandDto> CreateBrand([FromBody] CompetitorBrandCreateRequest req, CancellationToken ct) => reports.CreateBrandAsync(req, ct);

    /// <summary>Cambia una marca {name?, sortOrder?, isActive?}. 400; 404; 409 nombre repetido.</summary>
    [HttpPatch("visit-report-catalog/competitor-brands/{publicId:guid}"), RequirePermission(Manage)]
    [ProducesResponseType(typeof(SalesCompetitorBrandDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public Task<SalesCompetitorBrandDto> UpdateBrand(Guid publicId, [FromBody] CompetitorBrandUpdateRequest req, CancellationToken ct) => reports.UpdateBrandAsync(publicId, req, ct);
}
