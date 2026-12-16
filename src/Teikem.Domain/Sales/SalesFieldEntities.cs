using Teikem.Domain.Common;

namespace Teikem.Domain.Sales;

/// <summary>
/// Lote 256 — constantes de la «Ruta del vendedor en campo»: modos de la jornada, por qué se cerró, de dónde sale una visita y el origen de la ubicación del
/// cliente. El EntityType SALES_FIELD se siembra en la sección «2026-12-04 — Lote 256» de logistica-db-update.sql.
/// </summary>
public static class SalesFieldCodes
{
    /// <summary>EntityType de las jornadas y visitas (bitácora de auditoría).</summary>
    public const string EntityType = "SALES_FIELD";

    /// <summary>Persígueme: la app registra el camino (cada ~5 min o 100 m) mientras la jornada esté abierta.</summary>
    public const string ModeTrack = "TRACK";
    /// <summary>Solo llegadas: no se sigue el camino; solo se registra dónde estaba el vendedor al pulsar «Llegué a un cliente».</summary>
    public const string ModeCheckin = "CHECKIN";
    /// <summary>Lo que el vendedor puede abrir desde la app («Iniciar jornada»).</summary>
    public static readonly string[] Modes = { ModeTrack, ModeCheckin };
    /// <summary>
    /// 2026-12-15 — Sin rastreo: la jornada del día que junta las visitas que el vendedor registró con «Registrar visita» sin una jornada abierta (sin GPS ni
    /// seguimiento). La crea el servidor ya cerrada (de la primera llegada a la última salida o llegada del día) y nunca se abre; no se puede pedir al iniciar.
    /// </summary>
    public const string ModeNoTrack = "NOTRACK";

    /// <summary>La cerró el vendedor.</summary>
    public const string EndUser = "USER";
    /// <summary>Se cerró sola porque el vendedor abrió otra jornada.</summary>
    public const string EndAutoClosed = "AUTO_CLOSED";

    /// <summary>El vendedor pulsó «Llegué a un cliente» (actualiza la ubicación del cliente).</summary>
    public const string SourceManual = "MANUAL";
    /// <summary>La app la sugirió al detectar una parada cerca de un cliente con ubicación conocida y el vendedor dijo Sí (no cambia la ubicación).</summary>
    public const string SourceSuggested = "SUGGESTED";
    public static readonly string[] Sources = { SourceManual, SourceSuggested };

    /// <summary>Client.GeoSource: la ubicación salió de la llegada manual de un vendedor.</summary>
    public const string GeoSourceFieldVisit = "FIELD_VISIT";
}

/// <summary>
/// Lote 256 — jornada de un vendedor en campo. Una sola ABIERTA (EndedAtUtc NULL) por usuario y compañía (UX_SalesFieldSession_Open); abrir otra cierra la anterior
/// con EndReason AUTO_CLOSED. SalesRepId = el representante ligado al usuario al abrirla (si hay). Nunca DELETE.
/// </summary>
[AuditEntity(SalesFieldCodes.EntityType)]
public class SalesFieldSession : ITenantScoped, ISoftDeletable
{
    public int SalesFieldSessionId { get; set; }
    [NotAudited] public Guid PublicId { get; set; }
    public int TenantId { get; set; }
    public int UserId { get; set; }
    public int? SalesRepId { get; set; }
    public string Mode { get; set; } = SalesFieldCodes.ModeCheckin;
    public DateTime StartedAtUtc { get; set; }
    public DateTime? EndedAtUtc { get; set; }
    public string? EndReason { get; set; }
    public decimal? StartLat { get; set; }
    public decimal? StartLng { get; set; }
    public decimal? EndLat { get; set; }
    public decimal? EndLng { get; set; }
    public bool IsActive { get; set; } = true;
}

/// <summary>
/// Lote 256 — un punto del camino de una jornada TRACK. Registro técnico de alto volumen: sin bitácora; se borra a los SalesField:RetentionDays (60) días
/// (las jornadas y visitas se quedan).
/// </summary>
public class SalesFieldPing : ITenantScoped
{
    public long SalesFieldPingId { get; set; }
    public int TenantId { get; set; }
    public int SalesFieldSessionId { get; set; }
    public DateTime CapturedAtUtc { get; set; }
    public decimal Latitude { get; set; }
    public decimal Longitude { get; set; }
    public decimal? AccuracyM { get; set; }
    public decimal? SpeedMps { get; set; }
}

/// <summary>
/// Lote 256 — visita a un cliente dentro de una jornada. DistanceToClientM = distancia a la ubicación que tenía el cliente ANTES (NULL si no tenía). Una llegada
/// MANUAL actualiza la ubicación del cliente (ClientLocationUpdated) y guarda la anterior en PrevClientLat/PrevClientLng por si el vendedor se equivocó de cliente.
/// 2026-12-15 — Latitude/Longitude NULL (las dos) = visita «sin rastreo» («Registrar visita»): sin ubicación, no toca la del cliente ni sale en el mapa.
/// </summary>
[AuditEntity(SalesFieldCodes.EntityType)]
public class SalesFieldVisit : ITenantScoped, ISoftDeletable
{
    public int SalesFieldVisitId { get; set; }
    [NotAudited] public Guid PublicId { get; set; }
    public int TenantId { get; set; }
    public int SalesFieldSessionId { get; set; }
    public int ClientId { get; set; }
    public DateTime ArrivedAtUtc { get; set; }
    public DateTime? LeftAtUtc { get; set; }
    public decimal? Latitude { get; set; }
    public decimal? Longitude { get; set; }
    public decimal? AccuracyM { get; set; }
    public string Source { get; set; } = SalesFieldCodes.SourceManual;
    public int? DistanceToClientM { get; set; }
    public bool ClientLocationUpdated { get; set; }
    public decimal? PrevClientLat { get; set; }
    public decimal? PrevClientLng { get; set; }
    public string? Note { get; set; }
    public bool IsActive { get; set; } = true;

    // --- 2026-12-15 (requerimiento 12 del plan de ventas y rutas: duración de la visita) ---
    /// <summary>
    /// MANUAL = el vendedor corrigió la fecha o las horas de llegada y salida (PATCH de la visita); NULL = las horas son las que se registraron (llegada y salida
    /// marcadas o estimadas con el camino). La duración se calcula siempre con <see cref="SalesVisitDurationRules"/>.
    /// </summary>
    public string? TimeSource { get; set; }
    /// <summary>Cuándo y quién corrigió las horas la última vez (el antes y el después quedan en la bitácora SALES_FIELD).</summary>
    public DateTime? TimesEditedAtUtc { get; set; }
    public int? TimesEditedBy { get; set; }
}
