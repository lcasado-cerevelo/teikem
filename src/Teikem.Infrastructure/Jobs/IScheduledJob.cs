using Teikem.Domain.Constants;

namespace Teikem.Infrastructure.Jobs;

/// <summary>
/// Lote 50 (P2.2) — un trabajo programado en código. Se registra en DI (AddScheduledJob) y el ejecutor crea su fila por compañía
/// con el horario por omisión (sin pisar lo que el administrador cambie). RunAsync corre ya como la compañía (sin usuario).
/// </summary>
public interface IScheduledJob
{
    string Key { get; }
    string NameEs { get; }
    string NameEn { get; }
    string DescriptionEs { get; }
    string DescriptionEn { get; }
    string DefaultKind { get; }
    int? DefaultIntervalSeconds { get; }
    TimeSpan? DefaultDailyAt { get; }
    bool DefaultEnabled { get; }
    /// <summary>Tiempo máximo de una corrida; pasado este plazo se da por perdida y otra copia puede tomarla.</summary>
    TimeSpan MaxRuntime { get; }
    /// <summary>Devuelve un resumen corto (texto) de lo que hizo; una excepción cuenta como falla.</summary>
    Task<string?> RunAsync(JobRunContext context, CancellationToken ct);
}

/// <summary>Lo que recibe un trabajo al correr: la compañía y desde dónde se llamó.</summary>
public sealed record JobRunContext(int TenantId, string TriggeredBy, IServiceProvider Services, DateTime NowUtc);

public static class JobKeys
{
    public const string RunPurge = "JOB_RUN_PURGE";
    public const string InventorySweep = "INVENTORY_SWEEP";
    public const string Test = "JOB_TEST";
    public const string SalesBackorderScan = "SALES_BACKORDER_SCAN";
    /// <summary>Lote 75: pasa a Vencida lo facturado cuyo plazo ya pasó.</summary>
    public const string BillingOverdueScan = "BILLING_OVERDUE_SCAN";
    /// <summary>Lote 90: guarda la foto diaria de los indicadores (ríos del Pulso y Radar).</summary>
    public const string KpiSnapshot = "KPI_SNAPSHOT";
    /// <summary>Lote 92: envía por correo los informes programados que ya tocan.</summary>
    public const string ReportDelivery = "REPORT_DELIVERY";
    /// <summary>Lote 98: resume los hechos de los clientes y manda sus avisos.</summary>
    public const string ClientNotificationDigest = "CLIENT_NOTIFICATION_DIGEST";
    /// <summary>Lote 116: manda los avisos pendientes a los consignatarios.</summary>
    public const string ConsigneeNoticeDispatch = "CONSIGNEE_NOTICE_DISPATCH";
    /// <summary>Lote 132 (P11): corre las integraciones que tocan por horario y purga la bandeja vieja.</summary>
    public const string IntegrationRunDue = "INTEGRATION_RUN_DUE";
    /// <summary>Lote 136 (P11): entrega los webhooks pendientes (con reintentos de espera creciente) y purga las salidas viejas.</summary>
    public const string WebhookDelivery = "WEBHOOK_DELIVERY";
    /// <summary>Lote 137b (P11): arma y manda las salidas (archivos por SFTP/FTP y API saliente) con sus reintentos.</summary>
    public const string IntegrationOutput = "INTEGRATION_OUTPUT";
    /// <summary>Lote 141: revisa el inventario y avisa lotes por vencer o vencidos, saldo bajo, sin existencia y sin movimiento.</summary>
    public const string InventoryAlertScan = "INVENTORY_ALERT_SCAN";
    /// <summary>Lote 143: reserva el pendiente de los avisos de salida cuando entra mercancía y avisa.</summary>
    public const string ExitNoticeBackorderScan = "EXIT_NOTICE_BACKORDER_SCAN";
    /// <summary>Lote 168: revisa la flota y avisa documentos de vehículos y choferes por vencer o vencidos, y mantenimiento próximo o vencido.</summary>
    public const string FleetAlertScan = "FLEET_ALERT_SCAN";
    /// <summary>2026-10-23: purga los puntos y avisos del seguimiento de rutas más viejos que la retención.</summary>
    public const string DriverTrackingPurge = "DRIVER_TRACKING_PURGE";
    /// <summary>2026-10-23: manda al teléfono los avisos nuevos de los choferes (FCM).</summary>
    public const string DriverPushDispatch = "DRIVER_PUSH_DISPATCH";
    /// <summary>Lote 212 (B): borra o archiva las fotos del chat que pasaron sus días de vida.</summary>
    public const string MessageAttachmentPurge = "MESSAGE_ATTACHMENT_PURGE";
    /// <summary>Lote 225: el aviso de la mañana «Facturas por pasar a QuickBooks: N» (uno al día, solo si hay algo).</summary>
    public const string SalesQuickBooksPending = "SALES_QUICKBOOKS_PENDING";
    /// <summary>Lote 227: manda a la compañía enlazada las entregas pendientes y trae de vuelta su estatus.</summary>
    public const string IntercompanySync = "INTERCOMPANY_SYNC";
    /// <summary>Lote 248: avisa los documentos del cliente (y los precios especiales) por vencer o vencidos según los umbrales de la compañía.</summary>
    public const string DocumentExpiryScan = "DOCUMENT_EXPIRY_SCAN";
    /// <summary>Lote 258: caduca las solicitudes de autorización de órdenes con vencido que nadie resolvió a tiempo (cada 15 minutos).</summary>
    public const string SalesAuthExpiry = "SALES_AUTH_EXPIRY";
}
