namespace Teikem.Infrastructure.Contracts;

// 2026-12-15 (requerimiento 14 del plan de ventas y rutas) — frecuencia de compra del cliente. Reglas en Teikem.Domain.Sales.PurchaseFrequencyRules. Fechas «AAAA-MM-DD»
// en días de la compañía; montos sin IVU.

/// <summary>
/// La frecuencia de compra de un cliente en la ventana (Months = 3, 6 o 12; From–To con las dos fechas incluidas, To = hoy).
/// OrderCount = compras en la ventana (TeikemOrders órdenes de venta solicitadas, no canceladas, + HistoryOrders documentos del historial importado de QuickBooks);
/// PurchaseDays = días distintos con compra; AvgDaysBetween = promedio de días entre compras (null y EnoughData false = «sin datos suficientes»: menos de dos días con
/// compra); LastPurchaseDate = la última compra de cualquier fecha (no solo de la ventana; null = nunca) y DaysSinceLast = los días desde ella hasta hoy;
/// TotalAmount = lo comprado en la ventana, sin IVU; HistoryUntil = hasta qué día (exclusivo) cuenta el historial de este cliente (null = sin límite).
/// </summary>
public sealed record ClientPurchaseFrequencyDto(Guid ClientPublicId, int ClientId, string ClientCode, string ClientName, int Months, DateOnly From, DateOnly To,
    int OrderCount, int PurchaseDays, decimal? AvgDaysBetween, bool EnoughData, DateOnly? FirstPurchaseDate, DateOnly? LastPurchaseDate, int? DaysSinceLast,
    decimal TotalAmount, int TeikemOrders, int HistoryOrders, DateOnly? HistoryUntil);

/// <summary>Varios clientes a la vez: ClientIds = PublicId de los clientes (1 a 500; los repetidos cuentan una vez); Months = 3, 6 o 12 (6 por omisión).</summary>
public sealed record PurchaseFrequencyBatchRequest(IReadOnlyList<Guid>? ClientIds = null, int? Months = null);

/// <summary>
/// La frecuencia de varios clientes (Items en el orden pedido; los que no existen en la compañía no salen). En el listado de Análisis de ventas, Restricted = la
/// lista se acotó a los clientes del usuario (no tiene sales.viewall).
/// </summary>
public sealed record PurchaseFrequencyBatchDto(int Months, DateOnly From, DateOnly To, IReadOnlyList<ClientPurchaseFrequencyDto> Items, bool Restricted = false);
