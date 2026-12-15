namespace Teikem.Domain.Sales;

// ============================================================================================================================================================
// 2026-12-15 (requerimiento 10 del plan de ventas y rutas + pendiente del 2026-12-11 «Borrar mi pedido desde la app móvil») — el vendedor cambia y borra SUS
// PROPIOS pedidos desde la app mientras no se hayan recolectado. Es una REGLA DE PROPIEDAD, sin permiso nuevo: basta sales.create (quien toma pedidos) y ser
// quien capturó la orden (SalesOrder.RequestedBy). Lo demás (sales.cancel, sales.modify) sigue igual para la oficina y el supervisor en la web.
// Reglas puras (sin EF): SalesOrderService.Own carga los hechos y SalesOrderChangeService.CreateOwnAsync vuelve a exigirlos dentro de su transacción.
// Los mensajes son públicos: el manual y la FAQ los citan tal cual.
// ============================================================================================================================================================

/// <summary>Qué hace «Borrar» y «Editar» con un pedido propio.</summary>
public static class SalesOwnOrderActions
{
    /// <summary>Borrar un borrador: sin productos se borra; con productos queda «Cancelada» con el comentario de descarte (nunca se borra lo que tiene historial).</summary>
    public const string Discard = "DISCARD";
    /// <summary>Borrar una orden solicitada sin recolectar: se cancela con la regla de cancelación de siempre (libera lo reservado y retira lo pendiente).</summary>
    public const string Cancel = "CANCEL";
    /// <summary>Editar un borrador: se sigue en el pedido guiado (PATCH del borrador).</summary>
    public const string EditDraft = "EDIT_DRAFT";
    /// <summary>Editar una orden solicitada sin recolectar: una modificación (Lote 249) registrada por su dueño, sin sales.modify.</summary>
    public const string Modify = "MODIFY";
}

/// <summary>Lo que pasó al borrar un pedido propio.</summary>
public static class SalesOwnDeleteResults
{
    /// <summary>El borrador sin productos se borró (con su historial de estatus): ya no existe.</summary>
    public const string Deleted = "DELETED";
    /// <summary>El borrador con productos quedó «Cancelada» con el comentario de descarte.</summary>
    public const string Discarded = "DISCARDED";
    /// <summary>La orden solicitada quedó «Cancelada» y se liberó lo que tenía reservado.</summary>
    public const string Cancelled = "CANCELLED";
}

/// <summary>
/// Los hechos de una orden frente a su dueño. Collected = algo se recolectó (estatus PARTIAL o SHIPPED, una línea con despachado &gt; 0 o una recolección activa);
/// Billed = algo facturado (una línea con facturado &gt; 0 o el envío facturado); AwaitingAuthorization = borrador esperando autorización por vencido (Lote 258);
/// HasPendingChange = una modificación esperando la segunda aprobación (Lote 249).
/// </summary>
public sealed record SalesOwnOrderFacts(string StatusCode, bool IsOwner, bool Collected, bool Billed, bool AwaitingAuthorization, bool HasPendingChange);

/// <summary>
/// La decisión: Delete y Modify son la acción que procede (<see cref="SalesOwnOrderActions"/>) o null; si es null, el motivo exacto (para el botón y para el error).
/// </summary>
public sealed record SalesOwnOrderDecision(string? Delete, string? Modify, string? DeleteBlockedReason, string? ModifyBlockedReason);

public static class SalesOwnOrderRules
{
    // ------------------------------------------------------------------------------------------------ mensajes (públicos)
    /// <summary>403: la orden no la capturó quien pregunta.</summary>
    public const string NotOwner = "Solo puede cambiar o borrar los pedidos que usted tomó.";
    /// <summary>422: ya se recolectó algo de la orden.</summary>
    public const string Collected = "El pedido ya se recolectó en el almacén: ya no lo puede cambiar ni borrar. Si hace falta un cambio, pídaselo a la oficina de ventas.";
    /// <summary>422: la orden está cancelada.</summary>
    public const string Cancelled = "El pedido está cancelado: ya no se puede cambiar ni borrar.";
    /// <summary>422: la orden ya tiene algo facturado.</summary>
    public const string Billed = "El pedido ya está facturado: ya no lo puede cambiar ni borrar. Si hace falta un cambio, pídaselo a la oficina de ventas.";
    /// <summary>409: la orden tiene una modificación esperando la segunda aprobación.</summary>
    public const string PendingChange = "El pedido tiene un cambio esperando aprobación: espere la decisión antes de cambiarlo otra vez.";
    /// <summary>422: «Editar» de un borrador se hace en el pedido guiado, no con una modificación.</summary>
    public const string DraftUsesWizard = "El pedido está en borrador: siga editándolo en el pedido.";

    /// <summary>Comentario del historial de estatus al descartar un borrador con productos.</summary>
    public const string DiscardComment = "Borrador descartado por el vendedor desde la app.";
    /// <summary>Comentario del historial de estatus al cancelar una orden solicitada sin recolectar.</summary>
    public const string CancelComment = "Pedido cancelado por el vendedor desde la app, antes de recolectarse.";

    // ------------------------------------------------------------------------------------------------ recolectada

    /// <summary>
    /// «Recolectada» = el almacén ya sacó algo para la orden: estatus PARTIAL o SHIPPED, una línea con despachado &gt; 0 o una recolección activa (COLLECTED o PACKED).
    /// Despachar es lo que crea la recolección (PickBatch) y sube QtyShipped; una recolección deshecha (CANCELLED) no cuenta.
    /// </summary>
    public static bool IsCollected(string statusCode, IEnumerable<decimal> qtyShippedByLine, IEnumerable<string> activeBatchStatuses)
        => statusCode is SalesOrderStatuses.Partial or SalesOrderStatuses.Shipped
           || qtyShippedByLine.Any(q => q > 0m)
           || activeBatchStatuses.Any(s => s != Teikem.Domain.Constants.PickBatchStatuses.Cancelled);

    /// <summary>La misma regla sobre el estado que carga la modificación (Lote 249).</summary>
    public static bool IsCollected(ChangeOrderState state)
        => IsCollected(state.StatusCode, state.Lines.Select(l => l.QtyShipped), state.Batches.Select(b => b.StatusCode));

    // ------------------------------------------------------------------------------------------------ la decisión

    /// <summary>
    /// Qué puede hacer el dueño con su pedido. En orden: no es suyo (NotOwner) → cancelado → recolectado → facturado. Borrador: borrar = DISCARD; editar = EDIT_DRAFT
    /// salvo que espere autorización por vencido (el motivo es el del Lote 258: retirar la solicitud). Solicitado: borrar = CANCEL; editar = MODIFY salvo que
    /// tenga un cambio esperando aprobación.
    /// </summary>
    public static SalesOwnOrderDecision Evaluate(SalesOwnOrderFacts f)
    {
        if (!f.IsOwner) return Blocked(NotOwner);
        var code = (f.StatusCode ?? string.Empty).Trim().ToUpperInvariant();
        if (code == SalesOrderStatuses.Cancelled) return Blocked(Cancelled);
        if (f.Collected || code is SalesOrderStatuses.Partial or SalesOrderStatuses.Shipped) return Blocked(Collected);
        if (f.Billed) return Blocked(Billed);
        if (code == SalesOrderStatuses.Draft)
            return f.AwaitingAuthorization
                ? new SalesOwnOrderDecision(SalesOwnOrderActions.Discard, null, null, SalesAuthRules.LockedMessage)
                : new SalesOwnOrderDecision(SalesOwnOrderActions.Discard, SalesOwnOrderActions.EditDraft, null, null);
        if (code == SalesOrderStatuses.Requested)
            return f.HasPendingChange
                ? new SalesOwnOrderDecision(SalesOwnOrderActions.Cancel, null, null, PendingChange)
                : new SalesOwnOrderDecision(SalesOwnOrderActions.Cancel, SalesOwnOrderActions.Modify, null, null);
        return Blocked(Collected);   // un estatus desconocido no se toca
    }

    private static SalesOwnOrderDecision Blocked(string reason) => new(null, null, reason, reason);
}
