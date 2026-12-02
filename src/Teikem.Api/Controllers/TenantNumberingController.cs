using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Teikem.Api.Auth;
using Teikem.Domain.Constants;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Services;

namespace Teikem.Api.Controllers;

/// <summary>
/// Lote 251 (Lote B del plan de numeración de los documentos de la compañía; docs/plan-numeracion-documentos-compania.md) — Ajustes de la compañía →
/// «Numeración». Leer pide entrar a los ajustes (settings.view, o admin.tenant que lo incluye); cambiar el patrón, subir el siguiente número y
/// «Restablecer» piden el mismo permiso que edita los ajustes de la compañía (admin.tenant, decisión 6 del plan) y confirmar la identidad
/// ([RequireAal2]: sin reautenticación reciente, 403 aal2_required y la web abre su diálogo). La vista previa no guarda nada (admin.tenant, sin AAL2).
/// TenantId sale del principal; el servicio pasa por el filtro de tenant. La bitácora la escribe [AuditEntity("TENANT_NUMBERING")].
/// Errores (ProblemDetails): 400 con el campo (pattern, resetPeriod o nextValue) y el mensaje exacto del plan §2.5; 404 documento desconocido;
/// 409 «Con ese patrón el siguiente número (…) ya existe; suba el siguiente número.» y «El siguiente número no puede ser menor que el último emitido (…).».
/// </summary>
[ApiController]
[Route("api/v1/tenant/numbering")]
[Authorize]
[RequireModule(ModuleKeys.System)]
public sealed class TenantNumberingController(TenantNumberingService numbering) : ControllerBase
{
    /// <summary>Permiso de lectura: entrar a Ajustes de la compañía (o configurarla).</summary>
    public const string ViewPermission = "settings.view" + "|" + PermissionCatalog.AdminTenant;

    /// <summary>Los documentos de la compañía con su numeración vigente (sin los de módulos apagados), en el orden del catálogo; el nombre en el idioma de la petición.</summary>
    [HttpGet, RequirePermission(ViewPermission)]
    public Task<IReadOnlyList<TenantNumberingDto>> List(CancellationToken ct) => numbering.ListAsync(ct);

    /// <summary>Vista previa sin guardar: la validación de guardar (mensaje y campo, sin 400) y el ejemplo de ahora mismo. 404 si el documento no existe.</summary>
    [HttpPost("preview"), RequirePermission(PermissionCatalog.AdminTenant)]
    public Task<TenantNumberingPreviewDto> Preview([FromBody] TenantNumberingPreviewRequest req, CancellationToken ct) => numbering.PreviewAsync(req, ct);

    /// <summary>Cambia el patrón y el reinicio (no toca el contador; los documentos ya creados conservan su número). 400 con el campo; 404; 409.</summary>
    [HttpPut("{kind}"), RequirePermission(PermissionCatalog.AdminTenant), RequireAal2]
    public Task<TenantNumberingDto> Save(string kind, [FromBody] TenantNumberingSaveRequest req, CancellationToken ct) => numbering.SaveAsync(kind, req, ct);

    /// <summary>Sube el siguiente número del contador de la compañía (período de hoy), solo hacia arriba. 400 nextValue; 404; 409 menor que el último emitido.</summary>
    [HttpPut("{kind}/next-number"), RequirePermission(PermissionCatalog.AdminTenant), RequireAal2]
    public Task<TenantNumberingDto> SetNext(string kind, [FromBody] TenantNumberingNextRequest req, CancellationToken ct) => numbering.SetNextAsync(kind, req, ct);

    /// <summary>«Restablecer»: vuelve al patrón y al reinicio de fábrica (no toca el contador). 404; 409 si con la fábrica el siguiente número ya existe.</summary>
    [HttpPost("{kind}/reset"), RequirePermission(PermissionCatalog.AdminTenant), RequireAal2]
    public Task<TenantNumberingDto> Reset(string kind, CancellationToken ct) => numbering.ResetAsync(kind, ct);
}
