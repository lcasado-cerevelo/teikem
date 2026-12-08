using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Teikem.Api.Auth;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Services;

namespace Teikem.Api.Controllers;

/// <summary>
/// Lote 257 — importar el reporte «Facturas abiertas» de QuickBooks (simulación y confirmación) y enlazar a mano sus nombres (sales.receivables.import); los reportes
/// confirmados se ven con sales.analysis.view. Módulo Órdenes de venta. El TenantId sale de la sesión.
/// </summary>
[ApiController]
[Route("api/v1/receivables")]
[Authorize]
[RequireModule(ModuleKeys.SalesOrders)]
public sealed class ReceivablesController(ReceivableImportService importer) : ControllerBase
{
    private const string View = PermissionCatalog.SalesAnalysisView + "|" + PermissionCatalog.SalesAnalysisManage;

    /// <summary>
    /// Sube el reporte (multipart/form-data): file (CSV de QuickBooks, hasta 10 MB), cutoffDate (por omisión la fecha más reciente del archivo), dryRun (por omisión true:
    /// simula y no escribe), confirmLargeChange (exigido si el cambio es grande: 409 large_change), markToConfirmAsPaid (números de factura por confirmar que se marcan
    /// cobradas; uno por campo) y markAllToConfirmAsPaid. 400 con el mensaje exacto si el archivo no es el reporte, no trae filas o trae fechas imposibles.
    /// </summary>
    [HttpPost("import"), Consumes("multipart/form-data"), RequirePermission(PermissionCatalog.SalesReceivablesImport)]
    [RequestSizeLimit(12 * 1024 * 1024)]
    [ProducesResponseType(typeof(ArImportReportDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ArImportReportDto> Import(IFormFile? file, [FromForm] DateOnly? cutoffDate, [FromForm] bool? dryRun, [FromForm] bool? confirmLargeChange,
        [FromForm] List<string>? markToConfirmAsPaid, [FromForm] bool? markAllToConfirmAsPaid, CancellationToken ct)
    {
        if (file is not { Length: > 0 }) throw new ValidationException("file", ReceivableRules.FileRequiredMessage);
        if (file.Length > ReceivableRules.MaxFileBytes) throw new ValidationException("file", ReceivableRules.FileTooLargeMessage);
        using var buffer = new MemoryStream((int)file.Length);
        await file.CopyToAsync(buffer, ct);
        return await importer.ImportAsync(file.FileName, buffer.ToArray(), cutoffDate, dryRun ?? true, confirmLargeChange ?? false, markToConfirmAsPaid,
            markAllToConfirmAsPaid ?? false, ct);
    }

    /// <summary>Los reportes confirmados (hasta 200), el vigente primero (isCurrent).</summary>
    [HttpGet("batches"), RequirePermission(View)]
    [ProducesResponseType(typeof(IReadOnlyList<ArBatchDto>), StatusCodes.Status200OK)]
    public Task<IReadOnlyList<ArBatchDto>> Batches(CancellationToken ct) => importer.BatchesAsync(ct);

    /// <summary>Enlaza a mano un nombre de QuickBooks a un cliente: re-enlaza las filas de la foto vigente y queda para los próximos reportes (y el historial de ventas).</summary>
    [HttpPost("link"), RequirePermission(PermissionCatalog.SalesReceivablesImport)]
    [ProducesResponseType(typeof(ArLinkResultDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<ArLinkResultDto> Link([FromBody] ArLinkRequest? req, CancellationToken ct) => importer.LinkAsync(req, ct);
}

/// <summary>
/// Lote 257 — «Análisis de ventas › Morosidad» (sales.analysis.view o sales.analysis.manage). Mismo prefijo que <see cref="SalesAnalysisController"/> sin tocarlo
/// (receivables* no choca con sus rutas). Un cliente de otra compañía da 404.
/// </summary>
[ApiController]
[Route("api/v1/sales-analysis")]
[Authorize]
[RequireModule(ModuleKeys.SalesOrders)]
public sealed class ReceivablesReportController(ReceivableReportService report) : ControllerBase
{
    private const string View = PermissionCatalog.SalesAnalysisView + "|" + PermissionCatalog.SalesAnalysisManage;

    /// <summary>
    /// Informe de morosidad de la foto vigente: groupBy CLIENT (por omisión) | ROUTE | CHAIN | REP; filtros routeId (0 = sin ruta), repId (0 = sin representante),
    /// chainPublicId, clientPublicId, onlyOverdue y minOverdue. Trae la fecha de corte y su antigüedad, las filas agrupadas, todos los clientes filtrados y los totales.
    /// </summary>
    [HttpGet("receivables"), RequirePermission(View)]
    [ProducesResponseType(typeof(ArReportDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public Task<ArReportDto> Report([FromQuery] string? groupBy, [FromQuery] int? routeId, [FromQuery] int? repId, [FromQuery] Guid? chainPublicId,
        [FromQuery] Guid? clientPublicId, [FromQuery] bool onlyOverdue, [FromQuery] decimal? minOverdue, CancellationToken ct)
        => report.ReportAsync(groupBy, routeId, repId, chainPublicId, clientPublicId, onlyOverdue, minOverdue, ct);

    /// <summary>Detalle de un cliente: sus facturas con saldo (vencimiento, días, origen), créditos, facturas fuera del reporte y su bloqueo.</summary>
    [HttpGet("receivables/clients/{clientPublicId:guid}"), RequirePermission(View)]
    [ProducesResponseType(typeof(ClientReceivableDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<ClientReceivableDto> Client(Guid clientPublicId, CancellationToken ct) => report.ClientAsync(clientPublicId, ct);

    /// <summary>Listas «Por confirmar», «Externas sin emparejar» y «Sin pasar a QuickBooks».</summary>
    [HttpGet("receivables/pending"), RequirePermission(View)]
    [ProducesResponseType(typeof(ArPendingDto), StatusCodes.Status200OK)]
    public Task<ArPendingDto> Pending(CancellationToken ct) => report.PendingAsync(ct);
}

/// <summary>
/// Lote 257 — cuentas por cobrar del cliente para el asistente de la orden de venta (web y app) y la ficha del cliente: vencido, por vencer, créditos, antigüedad, la
/// foto y el bloqueo efectivo. clients.read o sales.view; módulo Órdenes de venta. 404 si el cliente no es de la compañía.
/// </summary>
[ApiController]
[Route("api/v1/clients")]
[Authorize]
[RequireModule(ModuleKeys.SalesOrders)]
public sealed class ClientReceivableController(ReceivableReportService report) : ControllerBase
{
    [HttpGet("{publicId:guid}/receivable"), RequirePermission(PermissionCatalog.ClientsRead + "|" + PermissionCatalog.SalesView)]
    [ProducesResponseType(typeof(ClientReceivableDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<ClientReceivableDto> Receivable(Guid publicId, CancellationToken ct) => report.ClientAsync(publicId, ct);
}
