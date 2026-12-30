using System.Globalization;

namespace Teikem.Domain.Sales;

/// <summary>Cómo se confirma lo que estaba «por confirmar» de una línea (ver <see cref="SalesPendingConfirmRules.RouteOf"/>).</summary>
public enum SalesPendingConfirmRoute
{
    /// <summary>Borrador: la cantidad pasa de «por confirmar» a confirmada en la misma línea; no se reserva nada (se reserva al enviar el pedido).</summary>
    DraftInPlace,
    /// <summary>Solicitada sin nada recolectado ni facturado: la misma línea sube su cantidad y reserva lo confirmado (con las reglas de backorder).</summary>
    InPlace,
    /// <summary>Ya se recolectó o facturó algo de la orden (o salió completa): lo confirmado viaja en una orden interna de ADICIÓN (Lote 249) que nace solicitada.</summary>
    Addition,
    /// <summary>Cancelada: lo que estaba por confirmar ya no se confirma (solo se ve).</summary>
    Blocked,
}

/// <summary>
/// 2026-12-15 (requerimiento 9 del plan de ventas y rutas) — PEDIDOS PARCIALES. Por omisión la orden se confirma COMPLETA; con «Confirmar parcial» el vendedor marca
/// cuánto de cada línea queda «por confirmar» (el cliente lo tiene que consultar). Se guarda en la MISMA línea: <c>QtyOrdered</c> = lo CONFIRMADO y
/// <c>QtyPendingConfirm</c> = lo que espera la confirmación del cliente (la línea entera puede quedar por confirmar: pedido 0 y por confirmar &gt; 0). Todo lo que ya
/// usa QtyOrdered (reserva, recolección, despacho, factura, total, impuesto, crédito y análisis) ve solo lo confirmado, sin tocarlo. NO es el backorder (falta de
/// inventario): son dos columnas distintas.
/// <list type="bullet">
/// <item>La parte por confirmar no reserva inventario, no se recolecta, no se despacha, no se factura, no suma al total ni al impuesto y no cuenta como vendida; se
/// muestra aparte como «Por confirmar: $X» (cantidad × precio de la línea, sin impuesto).</item>
/// <item>Confirmar (total o parcial) mueve cantidad de «por confirmar» a confirmada con la ruta de <see cref="RouteOf"/> y las reglas de siempre (múltiplo por paquete,
/// kit en piezas enteras, backorder, crédito); el precio es el que ya tenía la línea. Descartar (con motivo) la quita sin más.</item>
/// <item>Cada confirmación y cada descarte quedan en la bitácora de la orden con su nota (<see cref="ConfirmedNote"/> / <see cref="DiscardedNote"/>).</item>
/// </list>
/// </summary>
public static class SalesPendingConfirmRules
{
    public const int MaxDiscardReason = 300;

    // ------------------------------------------------------------------------------------------------ mensajes (públicos: el manual y la FAQ los citan)
    /// <summary>400 en lines[i].pendingQuantity.</summary>
    public const string PendingNegative = "La cantidad por confirmar no puede ser negativa.";
    /// <summary>400 en lines[i].pendingQuantity.</summary>
    public const string PendingAboveQuantity = "La cantidad por confirmar no puede pasar de la cantidad de la línea.";
    /// <summary>400 en lines[i].pendingQuantity: los mismos decimales que la cantidad.</summary>
    public const string PendingDecimals = "La cantidad por confirmar admite hasta 3 decimales.";
    /// <summary>400 en lines al enviar (solicitar): ninguna línea tiene nada confirmado.</summary>
    public const string NothingConfirmed = "Todo el pedido está por confirmar: confirme al menos un producto para enviarlo.";
    /// <summary>422 al confirmar o descartar en una orden cancelada.</summary>
    public const string OrderCancelled = "La orden está cancelada: lo que estaba por confirmar ya no se confirma ni se descarta.";
    /// <summary>400 en quantity: la cantidad a confirmar o descartar.</summary>
    public const string QuantityRequired = "Indique una cantidad mayor que cero.";
    /// <summary>400 en reason al descartar.</summary>
    public const string DiscardReasonRequired = "Indique el motivo para descartar lo que estaba por confirmar.";
    public static readonly string DiscardReasonTooLong = $"El motivo del descarte no puede pasar de {MaxDiscardReason} caracteres.";
    /// <summary>403: quien confirma o descarta no es el dueño del pedido y no tiene sales.modify.</summary>
    public const string NotOwner = "Solo puede confirmar o descartar lo por confirmar de los pedidos que usted tomó.";

    /// <summary>409: la línea no tiene nada por confirmar (otra persona ya lo resolvió).</summary>
    public static string NothingPending(int lineNo, string sku) => $"La línea {lineNo} ({sku}) no tiene nada por confirmar.";
    /// <summary>400 en quantity: se pide confirmar o descartar más de lo que está por confirmar.</summary>
    public static string AbovePending(string sku, decimal pending) => $"De {sku} solo quedan {Qty(pending)} por confirmar.";
    /// <summary>422 al cerrar con faltante una línea con algo por confirmar.</summary>
    public static string CloseWithPending(string sku, decimal pending)
        => $"{sku} tiene {Qty(pending)} por confirmar: confírmelo o descártelo antes de cerrar la línea.";

    // ------------------------------------------------------------------------------------------------ notas de la bitácora
    /// <summary>Nota de la bitácora al confirmar en la misma orden.</summary>
    public static string ConfirmedNote(string user, string sku, decimal qty) => $"{user} confirmó {Qty(qty)} de {sku} que estaba por confirmar.";
    /// <summary>Nota de la bitácora al confirmar con una orden interna de adición (ya se había recolectado o facturado algo).</summary>
    public static string ConfirmedAsAdditionNote(string user, string sku, decimal qty, string additionNumber)
        => $"{user} confirmó {Qty(qty)} de {sku} que estaba por confirmar: va en la adición {additionNumber}.";
    /// <summary>Nota de la bitácora al descartar.</summary>
    public static string DiscardedNote(string user, string sku, decimal qty, string reason) => $"{user} descartó {Qty(qty)} de {sku} que estaba por confirmar. Motivo: {reason}";
    /// <summary>Comentario del historial de estatus cuando, resuelto lo por confirmar, la orden queda terminada (despachada o cancelada).</summary>
    public const string ResolvedComment = "Se resolvió lo que estaba por confirmar.";
    /// <summary>Notas de la orden de adición que nace de una confirmación (va detrás de «Adición de OV-…»).</summary>
    public static string AdditionNotes(int lineNo, string sku) => $"Confirmación de lo por confirmar (línea {lineNo}, {sku})";

    // ------------------------------------------------------------------------------------------------ reglas
    /// <summary>
    /// La cantidad por confirmar de una línea del pedido: vacía = 0 (la línea va completa); ≥ 0, hasta 3 decimales y no más que la cantidad de la línea. Null = vale.
    /// </summary>
    public static string? PendingError(decimal? pending, decimal quantity)
    {
        if (pending is not decimal p || p == 0m) return null;
        if (p < 0m) return PendingNegative;
        if (decimal.Round(p, 3) != p) return PendingDecimals;
        if (p > quantity) return PendingAboveQuantity;
        return null;
    }

    /// <summary>La parte confirmada de una línea: la cantidad menos lo por confirmar (nunca negativa).</summary>
    public static decimal Confirmed(decimal quantity, decimal? pending) => Math.Max(0m, quantity - (pending ?? 0m));

    /// <summary>Lo que se confirma o descarta: vacío = todo lo que queda por confirmar. Devuelve (cantidad, error).</summary>
    public static (decimal Quantity, string? Error) Take(decimal? requested, decimal pending, string sku)
    {
        if (requested is null) return (pending, null);
        var q = requested.Value;
        if (q <= 0m) return (0m, QuantityRequired);
        if (decimal.Round(q, 3) != q) return (0m, SalesRules.QuantityDecimals);
        if (q > pending) return (0m, AbovePending(sku, pending));
        return (q, null);
    }

    /// <summary>El motivo del descarte: obligatorio, recortado, hasta 300. Devuelve (motivo, error).</summary>
    public static (string? Reason, string? Error) NormalizeReason(string? reason)
    {
        if (string.IsNullOrWhiteSpace(reason)) return (null, DiscardReasonRequired);
        var r = reason.Trim();
        return r.Length > MaxDiscardReason ? (null, DiscardReasonTooLong) : (r, null);
    }

    /// <summary>
    /// La ruta de la confirmación: borrador → en la línea (sin reservar); cancelada → bloqueada; solicitada o parcial sin nada recolectado ni facturado → en la línea,
    /// reservando; con algo recolectado (despachado &gt; 0 en alguna línea) o facturado, o ya despachada completa → ADICIÓN (la orden madre no se toca: lo que el
    /// almacén ya preparó, empacó o facturó no se reabre).
    /// </summary>
    public static SalesPendingConfirmRoute RouteOf(string statusCode, bool anyShipped, bool billed)
    {
        if (statusCode == SalesOrderStatuses.Draft) return SalesPendingConfirmRoute.DraftInPlace;
        if (statusCode == SalesOrderStatuses.Cancelled) return SalesPendingConfirmRoute.Blocked;
        if (statusCode == SalesOrderStatuses.Requested && !anyShipped && !billed) return SalesPendingConfirmRoute.InPlace;
        return SalesPendingConfirmRoute.Addition;
    }

    /// <summary>El código que ve la pantalla: DRAFT_IN_PLACE | IN_PLACE | ADDITION | BLOCKED.</summary>
    public static string RouteCode(SalesPendingConfirmRoute route) => route switch
    {
        SalesPendingConfirmRoute.DraftInPlace => "DRAFT_IN_PLACE",
        SalesPendingConfirmRoute.InPlace => "IN_PLACE",
        SalesPendingConfirmRoute.Addition => "ADDITION",
        _ => "BLOCKED",
    };

    /// <summary>
    /// Lo por confirmar de una línea en dinero, a 4 decimales, sin impuesto: cantidad × precio. 2026-12-30: con precio por paquete, lo que subiría el neto de la línea al
    /// confirmarlo (<paramref name="confirmed"/> = lo ya confirmado: 5 confirmadas y 1 pendiente completan un paquete de 3).
    /// </summary>
    public static decimal PendingAmount(decimal pending, decimal unitPrice, decimal confirmed = 0m, PackPrice? pack = null)
        => pending <= 0m ? 0m : pack is null ? SalesRules.LineAmount(pending, unitPrice)
            : Math.Max(0m, PackPriceRules.Net(confirmed + pending, unitPrice, pack) - PackPriceRules.Net(confirmed, unitPrice, pack));

    private static string Qty(decimal q) => q.ToString("0.###", CultureInfo.InvariantCulture);
}
