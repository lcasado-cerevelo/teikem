namespace Teikem.Infrastructure.Abstractions;

/// <summary>
/// Contexto de ejecución del request: el TenantId sale del principal autenticado (JWT), NUNCA del request.
/// Lo llena TenantContextMiddleware a partir de los claims; los seeders y jobs lo fijan explícitamente.
/// </summary>
public interface ITenantContext
{
    int? TenantId { get; }
    int? UserId { get; }
    bool IsAuthenticated { get; }
    bool IsPlatformAdmin { get; }
    string Lang { get; }
    /// <summary>Solo para operaciones de plataforma (aprovisionar tenants, seeders). Apaga el filtro global.</summary>
    bool TenantFilterDisabled { get; }
    Guid CorrelationId { get; }
    string? IpAddress { get; }
    string? UserAgent { get; }
    /// <summary>Instante de la última verificación AAL2 (step-up) que trae el access token, si alguna.</summary>
    DateTime? Aal2VerifiedAtUtc { get; }
    /// <summary>Alcance de datos del usuario (UserDataScope): almacenes que puede ver. null = sin restricción (todos).</summary>
    IReadOnlyCollection<int>? ScopedWarehouseIds => null;
    /// <summary>Alcance de datos del usuario (UserDataScope): clientes que puede ver. null = sin restricción (todos).</summary>
    IReadOnlyCollection<int>? ScopedClientIds => null;
    /// <summary>Lote 101: sesión de un usuario de PORTAL (claim `kind` = PORTAL).</summary>
    bool IsPortal => false;
    /// <summary>Lote 101: el cliente de la sesión del portal (claim `cid`); null en sesiones del staff.</summary>
    int? PortalClientId => null;
    /// <summary>Lote 117: el consignatario de la sesión (claim `loc`); null en sesiones del staff y en las personas del cliente.</summary>
    int? PortalLocationId => null;
    /// <summary>Mensajes bilingües F2: la petición trajo un idioma propio (X-Lang, ?lang= o Accept-Language). Sin él, <see cref="Lang"/> es el
    /// español por omisión y no se guarda como preferencia de la persona al iniciar sesión.</summary>
    bool LangFromRequest => false;
}

/// <summary>Implementación mutable (scoped). El middleware y los seeders la configuran.</summary>
public sealed class TenantContext : ITenantContext
{
    public int? TenantId { get; set; }
    public int? UserId { get; set; }
    public bool IsAuthenticated { get; set; }
    public bool IsPlatformAdmin { get; set; }
    public string Lang { get; set; } = Domain.Common.MultilingualText.DefaultLang;
    public bool TenantFilterDisabled { get; set; }
    public Guid CorrelationId { get; set; } = Guid.NewGuid();
    public string? IpAddress { get; set; }
    public string? UserAgent { get; set; }
    public DateTime? Aal2VerifiedAtUtc { get; set; }
    public IReadOnlyCollection<int>? ScopedWarehouseIds { get; set; }
    public IReadOnlyCollection<int>? ScopedClientIds { get; set; }
    public bool IsPortal { get; set; }
    /// <summary>Lote 135: la sesión es una llave de API (token con kind=API); solo puede usar las rutas de sus alcances.</summary>
    public bool IsApiKey { get; set; }
    public int? PortalClientId { get; set; }
    public int? PortalLocationId { get; set; }
    public bool LangFromRequest { get; set; }

    public int RequireTenantId() => TenantId ?? throw new Exceptions.ForbiddenException("No hay tenant activo en la sesión.");
    public int RequireUserId() => UserId ?? throw new Exceptions.UnauthorizedException();

    /// <summary>Ejecuta un bloque con el filtro de tenant apagado (uso interno de plataforma).</summary>
    public IDisposable BypassTenantFilter()
    {
        var prev = TenantFilterDisabled;
        TenantFilterDisabled = true;
        return new Restore(() => TenantFilterDisabled = prev);
    }

    /// <summary>Ejecuta un bloque como un tenant concreto (seeders / aprovisionamiento).</summary>
    public IDisposable As(int tenantId, int? userId = null)
    {
        var (t, u) = (TenantId, UserId);
        TenantId = tenantId;
        if (userId.HasValue) UserId = userId;
        return new Restore(() => { TenantId = t; UserId = u; });
    }

    /// <summary>
    /// Ejecuta un bloque como un tenant concreto SIN usuario (flujos anónimos del aparato): la bitácora y los eventos
    /// no heredan el usuario de un bearer ajeno que venga en la petición. Restaura ambos al salir.
    /// </summary>
    public IDisposable AsAnonymous(int tenantId)
    {
        var (t, u) = (TenantId, UserId);
        TenantId = tenantId;
        UserId = null;
        return new Restore(() => { TenantId = t; UserId = u; });
    }

    private sealed class Restore(Action a) : IDisposable { public void Dispose() => a(); }
}
