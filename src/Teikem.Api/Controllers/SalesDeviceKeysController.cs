using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Teikem.Api.Auth;
using Teikem.Domain.Constants;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Services;

namespace Teikem.Api.Controllers;

/// <summary>
/// 2026-12-30 — la llave del teléfono del vendedor (módulo SALES_ORDERS; sales.create Y sales.offline, como la subida sin conexión): el teléfono registrado firma cada pedido
/// (deviceSignature en POST /sync/sales/orders) y el servidor lo solicita sin otra confirmación, aunque nadie esté delante. No caduca: se revoca aquí, al cambiar la contraseña
/// o al desactivar a la persona.
/// </summary>
[ApiController]
[Route("api/v1/sales-orders/device-keys")]
[Authorize]
[RequireModule(ModuleKeys.SalesOrders)]
[RequirePermission(PermissionCatalog.SalesCreate)]
public sealed class SalesDeviceKeysController(SalesDeviceKeyService keys) : ControllerBase
{
    /// <summary>
    /// Registra este teléfono con la contraseña de la persona (mfaCode solo si GET submit-auth dice que hace falta). publicKey = ECDSA P-256 en SPKI, base64; protection =
    /// BIOMETRIC | PIN. Registrar otra vez el mismo deviceId revoca la llave anterior. 400 por campo; la contraseña mala cuenta para el bloqueo de la cuenta.
    /// </summary>
    [HttpPost, RequirePermission(PermissionCatalog.SalesOffline)]
    [ProducesResponseType(typeof(SalesDeviceKeyDto), StatusCodes.Status200OK), ProducesResponseType(StatusCodes.Status400BadRequest)]
    public Task<SalesDeviceKeyDto> Register([FromBody] SalesDeviceKeyRequest? req, CancellationToken ct)
        => keys.RegisterAsync(req, long.TryParse(User.FindFirst(TeikemClaims.SessionId)?.Value, out var s) ? s : 0, ct);

    /// <summary>Mis teléfonos registrados (activos), el más reciente primero.</summary>
    [HttpGet, RequirePermission(PermissionCatalog.SalesOffline)]
    public Task<IReadOnlyList<SalesDeviceKeyDto>> Mine(CancellationToken ct) => keys.MineAsync(ct);

    /// <summary>Quita uno de mis teléfonos (204): sus pedidos firmados que no hayan subido piden confirmación. 404 si no es mío o ya estaba quitado.</summary>
    [HttpDelete("{publicId:guid}"), RequirePermission(PermissionCatalog.SalesOffline)]
    [ProducesResponseType(StatusCodes.Status204NoContent), ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Revoke(Guid publicId, CancellationToken ct)
    {
        await keys.RevokeMineAsync(publicId, ct);
        return NoContent();
    }
}

/// <summary>2026-12-30 — los teléfonos registrados de un usuario (Sistema → Roles y usuarios, ficha del usuario; admin.users): verlos y quitarlos. 404 si no es de la compañía.</summary>
[ApiController]
[Route("api/v1/users")]
[SkipIdempotency("teléfonos de otro usuario (todo /api/v1/users queda fuera de la idempotencia)")]
[Authorize]
[RequireModule(ModuleKeys.SalesOrders)]
public sealed class UserSalesDeviceKeysController(SalesDeviceKeyService keys) : ControllerBase
{
    [HttpGet("{userId:int}/sales-device-keys"), RequirePermission(PermissionCatalog.AdminUsers)]
    [ProducesResponseType(typeof(IReadOnlyList<SalesDeviceKeyDto>), StatusCodes.Status200OK), ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<IReadOnlyList<SalesDeviceKeyDto>> List(int userId, CancellationToken ct) => keys.OfUserAsync(userId, ct);

    [HttpDelete("{userId:int}/sales-device-keys/{publicId:guid}"), RequirePermission(PermissionCatalog.AdminUsers)]
    [ProducesResponseType(StatusCodes.Status204NoContent), ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Revoke(int userId, Guid publicId, CancellationToken ct)
    {
        await keys.RevokeOfUserAsync(userId, publicId, ct);
        return NoContent();
    }
}
