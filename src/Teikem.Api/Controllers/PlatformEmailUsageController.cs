using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Teikem.Api.Auth;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.EmailUsage;

namespace Teikem.Api.Controllers;

/// <summary>
/// 2026-12-17 — «Correos enviados» (solo el administrador de la plataforma, política PlatformAdmin; cualquier otra sesión recibe 403): consumo por día o mes,
/// límites con aviso al 80 % y al 100 % y su historial. Ninguna acción recibe la compañía de la sesión: la compañía es un filtro o el ámbito de un límite.
/// </summary>
[ApiController]
[SkipIdempotency("plataforma: todo /api/v1/platform va excluido de la bitácora de idempotencia (Lote 8A)")]
[Route("api/v1/platform/email-usage")]
[Authorize(Policy = Policies.PlatformAdmin)]
public sealed class PlatformEmailUsageController(EmailUsageService usage) : ControllerBase
{
    /// <summary>Consumo de from a to (incluidos; por omisión el mes en curso), groupBy DAY|MONTH, tenant = PublicId o «none» (sin compañía), kind, account. 400 rango.</summary>
    [HttpGet]
    public Task<EmailUsageReportDto> Usage([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] string? groupBy, [FromQuery] string? tenant,
        [FromQuery] string? kind, [FromQuery] string? account, CancellationToken ct)
        => usage.UsageAsync(from, to, groupBy, tenant, kind, account, ct);

    [HttpGet("limits")]
    public Task<IReadOnlyList<EmailUsageLimitDto>> Limits(CancellationToken ct) => usage.LimitsAsync(ct);

    /// <summary>Alta de un límite. 400 validación, 404 compañía, 409 nombre repetido.</summary>
    [HttpPost("limits")]
    public Task<EmailUsageLimitDto> CreateLimit([FromBody] EmailUsageLimitRequest req, CancellationToken ct) => usage.CreateLimitAsync(req, ct);

    /// <summary>Cambio de un límite (recalcula sin repetir ni perder avisos). 400, 404, 409.</summary>
    [HttpPut("limits/{publicId:guid}")]
    public Task<EmailUsageLimitDto> UpdateLimit(Guid publicId, [FromBody] EmailUsageLimitRequest req, CancellationToken ct) => usage.UpdateLimitAsync(publicId, req, ct);

    [HttpPut("limits/{publicId:guid}/active")]
    public Task<EmailUsageLimitDto> SetLimitActive(Guid publicId, [FromBody] EmailUsageLimitActiveRequest req, CancellationToken ct) => usage.SetActiveAsync(publicId, req.IsActive, ct);

    /// <summary>Eliminar (deja de verse y de avisar; sus avisos quedan en el historial). 404.</summary>
    [HttpDelete("limits/{publicId:guid}")]
    public async Task<IActionResult> DeleteLimit(Guid publicId, CancellationToken ct) { await usage.DeleteLimitAsync(publicId, ct); return NoContent(); }

    [HttpGet("alerts")]
    public Task<IReadOnlyList<EmailUsageAlertDto>> Alerts([FromQuery] int take = 200, CancellationToken ct = default) => usage.AlertsAsync(take, ct);
}

/// <summary>
/// 2026-12-17 — «Cuenta de Brevo» (solo el administrador de la plataforma): el NOMBRE de la variable de entorno con la llave, global y por compañía. Nunca la
/// llave ni ninguna parte de ella. 400 nombre no válido (solo ^Brevo__[A-Za-z0-9_]{1,60}$), 404 compañía.
/// </summary>
[ApiController]
[SkipIdempotency("plataforma: todo /api/v1/platform va excluido de la bitácora de idempotencia (Lote 8A)")]
[Route("api/v1/platform/email-accounts")]
[Authorize(Policy = Policies.PlatformAdmin)]
public sealed class PlatformEmailAccountsController(BrevoAccountService accounts) : ControllerBase
{
    [HttpGet]
    public Task<BrevoAccountsDto> Get(CancellationToken ct) => accounts.GetAsync(ct);

    [HttpPut("global")]
    public Task<BrevoAccountsDto> SetGlobal([FromBody] BrevoAccountVariableRequest req, CancellationToken ct) => accounts.SetGlobalAsync(req, ct);

    [HttpPut("tenants/{publicId:guid}")]
    public Task<BrevoAccountsDto> SetTenant(Guid publicId, [FromBody] BrevoAccountVariableRequest req, CancellationToken ct) => accounts.SetTenantAsync(publicId, req, ct);

    [HttpDelete("tenants/{publicId:guid}")]
    public Task<BrevoAccountsDto> RemoveTenant(Guid publicId, CancellationToken ct) => accounts.RemoveTenantAsync(publicId, ct);
}
