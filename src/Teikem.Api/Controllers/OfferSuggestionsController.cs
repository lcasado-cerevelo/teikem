using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Teikem.Api.Auth;
using Teikem.Domain.Constants;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Services;

namespace Teikem.Api.Controllers;

/// <summary>
/// 2026-12-23 — sugerencias de ofertas (módulo SALES_ORDERS): el sistema sugiere con reglas sobre los datos de la compañía y una persona decide; nada se publica solo. Todo
/// con sales.pricelist (el permiso que crea ofertas): las filas llevan costo y margen. Se calcula al pedirlo. La compañía sale de la sesión.
/// </summary>
[ApiController]
[Route("api/v1/offer-suggestions")]
[Authorize]
[RequireModule(ModuleKeys.SalesOrders)]
public sealed class OfferSuggestionsController(OfferSuggestionService suggestions) : ControllerBase
{
    /// <summary>
    /// Las sugerencias de hoy: una fila por producto con todos sus motivos, su departamento (categoría raíz), los números y el precio sugerido (o por qué no lo hay). type =
    /// solo las filas con ese motivo; q = el SKU, el nombre, la marca o la categoría contiene; brand = la marca; categoryId = el departamento o la categoría con todas sus
    /// subcategorías (0 = sin categoría). Hasta 200 por tipo. 400 si el tipo no existe.
    /// </summary>
    [HttpGet, RequirePermission(PermissionCatalog.SalesPricelist)]
    [ProducesResponseType(typeof(OfferSuggestionListDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public Task<OfferSuggestionListDto> List([FromQuery] string? type, [FromQuery] string? q, [FromQuery] string? brand, [FromQuery] int? categoryId, CancellationToken ct)
        => suggestions.ListAsync(type, q, brand, categoryId, ct);

    /// <summary>Los criterios de la compañía con sus límites (sin haberlos cambiado, los de por omisión).</summary>
    [HttpGet("settings"), RequirePermission(PermissionCatalog.SalesPricelist)]
    public Task<OfferSuggestionSettingsDto> Settings(CancellationToken ct) => suggestions.GetSettingsAsync(ct);

    /// <summary>Cambia los criterios (lo que no viene no cambia). 400 por campo fuera de sus límites o si los descuentos no van de menor a mayor.</summary>
    [HttpPut("settings"), RequirePermission(PermissionCatalog.SalesPricelist)]
    [ProducesResponseType(typeof(OfferSuggestionSettingsDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public Task<OfferSuggestionSettingsDto> UpdateSettings([FromBody] OfferSuggestionSettingsRequest req, CancellationToken ct) => suggestions.UpdateSettingsAsync(req, ct);

    /// <summary>Lo descartado que todavía no vence (quién, cuándo, hasta cuándo y por qué).</summary>
    [HttpGet("dismissed"), RequirePermission(PermissionCatalog.SalesPricelist)]
    public Task<IReadOnlyList<OfferSuggestionDismissedDto>> Dismissed(CancellationToken ct) => suggestions.DismissedAsync(ct);

    /// <summary>Descarta (pospone) sugerencias: producto y motivos, por los días pedidos (1 a 365; sin ellos, los del criterio). Devuelve lo descartado.</summary>
    [HttpPost("dismiss"), RequirePermission(PermissionCatalog.SalesPricelist)]
    [ProducesResponseType(typeof(IReadOnlyList<OfferSuggestionDismissedDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<IReadOnlyList<OfferSuggestionDismissedDto>> Dismiss([FromBody] OfferSuggestionDismissRequest req, CancellationToken ct) => suggestions.DismissAsync(req, ct);

    /// <summary>Restaura lo descartado: vuelve a salir si sigue cumpliendo el criterio.</summary>
    [HttpPost("restore"), RequirePermission(PermissionCatalog.SalesPricelist)]
    [ProducesResponseType(typeof(IReadOnlyList<OfferSuggestionDismissedDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<IReadOnlyList<OfferSuggestionDismissedDto>> Restore([FromBody] OfferSuggestionRestoreRequest req, CancellationToken ct) => suggestions.RestoreAsync(req, ct);

    /// <summary>
    /// Crea la oferta EN BORRADOR con los productos y precios escogidos (nunca publicada: se publica en su ficha). Cada precio, entre el piso (costo más margen mínimo, o
    /// precio mínimo) y el precio de hoy. 400/404/422 con los mensajes de las ofertas y los de aquí; todo o nada.
    /// </summary>
    [HttpPost("create-offer"), RequirePermission(PermissionCatalog.SalesPricelist)]
    [ProducesResponseType(typeof(OfferDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status422UnprocessableEntity)]
    public Task<OfferDto> CreateOffer([FromBody] OfferSuggestionCreateOfferRequest req, CancellationToken ct) => suggestions.CreateOfferAsync(req, ct);
}
