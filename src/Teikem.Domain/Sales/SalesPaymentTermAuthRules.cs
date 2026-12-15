using System.Globalization;

namespace Teikem.Domain.Sales;

/// <summary>
/// 2026-12-15 (requerimiento 2 del plan de ventas y rutas, «Cambio de término de pago y autorización») — reglas PURAS de la solicitud de autorización del cambio de
/// término de pago (SalesOrderAuthRequest con Kind = PAYMENT_TERM; probadas con xunit):
/// <list type="bullet">
/// <item>Cambiar el término de la orden a uno DISTINTO del perfil del cliente sigue exigiendo sales.payment.loosen («Cambiar términos de pago») y un motivo (Lote 260/271).</item>
/// <item>Quien NO tiene sales.payment.approve («Aprobar cambios de término de pago») y somete (o modifica) una orden con un término distinto del cliente la deja SOLICITADA
/// (reserva, sigue su curso) pero con una solicitud PAYMENT_TERM pendiente: no se despacha ni se factura hasta que se apruebe. Quien tiene el permiso de aprobar se lo
/// aprueba solo (no se pide nada, como antes).</item>
/// <item>Aprobada: la orden sigue con el término pedido. Rechazada, caducada o retirada: la orden VUELVE a la forma de pago del perfil del cliente (SalesPaymentRules.Prefill)
/// y sigue su curso; nunca se queda detenida.</item>
/// <item>La adición interna de una orden (Lote 249) no pide nada: hereda la forma de pago de la madre.</item>
/// </list>
/// Mensajes exactos en español; su versión en inglés vive en Localization/en/autorizacion-de-termino-de-pago.json.
/// </summary>
public static class SalesPaymentTermAuthRules
{
    private static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

    // ---------------------------------------------------------------- mensajes

    /// <summary>422 al despachar (recolección) una orden con el cambio de término pendiente.</summary>
    public const string AwaitingDispatchMessage = "La orden espera la autorización del cambio de término de pago: no se despacha ni se factura hasta que se apruebe o se rechace.";
    /// <summary>400 en «kind» de retirar o de la cola.</summary>
    public const string KindInvalidMessage = "El tipo de autorización debe ser OVERDUE o PAYMENT_TERM.";
    /// <summary>Nota de la solicitud que se retira sola porque la orden volvió a la forma de pago del cliente (modificación).</summary>
    public const string BackToClientNote = "La forma de pago volvió a la del cliente.";
    /// <summary>Nota de la solicitud que se retira sola porque se pidió otro término (modificación).</summary>
    public const string ReplacedNote = "Se reemplazó por otro cambio de término de pago.";
    /// <summary>Nota de la solicitud que se retira sola porque alguien con el permiso de aprobar cambió el término.</summary>
    public const string SupersededByApproverNote = "La forma de pago la cambió quien puede aprobarla.";

    /// <summary>Comentarios de la bitácora de la orden ($reason) al volver a la forma de pago del cliente: {0} = el término pedido, {1} = quién, {2} = el motivo, {3} = el del cliente.</summary>
    public const string RejectedAuditFormat = "Cambio de término de pago a {0} rechazado por {1}: {2}. La orden vuelve a la forma de pago del cliente ({3}).";
    public const string ExpiredAuditFormat = "La autorización del cambio de término de pago a {0} caducó sin respuesta. La orden vuelve a la forma de pago del cliente ({1}).";
    public const string WithdrawnAuditFormat = "Se retiró la solicitud del cambio de término de pago a {0}. La orden vuelve a la forma de pago del cliente ({1}).";
    /// <summary>La etiqueta cuando el cliente no tiene término de pago (se trata como contra entrega).</summary>
    public const string NoClientTermLabel = "sin término de pago";

    public static string RejectedAudit(string requested, string who, string note, string client) => string.Format(Inv, RejectedAuditFormat, requested, who, note, client);
    public static string ExpiredAudit(string requested, string client) => string.Format(Inv, ExpiredAuditFormat, requested, client);
    public static string WithdrawnAudit(string requested, string client) => string.Format(Inv, WithdrawnAuditFormat, requested, client);

    // ---------------------------------------------------------------- decisiones

    /// <summary>¿El tipo es el del cambio de término de pago?</summary>
    public static bool IsPaymentTerm(string? kind) => string.Equals(kind, SalesAuthCodes.KindPaymentTerm, StringComparison.Ordinal);

    /// <summary>El tipo de la cola o de retirar normalizado: vacío = <paramref name="fallback"/>; null en Kind si no es válido.</summary>
    public static (string? Kind, bool Valid) ParseKind(string? raw, string? fallback = null)
    {
        var s = raw?.Trim().ToUpperInvariant();
        if (string.IsNullOrEmpty(s)) return (fallback, true);
        return SalesAuthCodes.Kinds.Contains(s) ? (s, true) : (null, false);
    }

    /// <summary>
    /// ¿Someter la orden abre una solicitud? Sí cuando su forma de pago es distinta de la del cliente, no es una adición interna y quien somete no puede aprobarla.
    /// </summary>
    public static bool NeedsAuthorization(bool differsFromClient, bool isAddition, bool canApprove) => differsFromClient && !isAddition && !canApprove;

    /// <summary>Qué hacer con la solicitud del cambio de término cuando la forma de pago de una orden ya solicitada cambia (modificación).</summary>
    public enum SyncAction { None, Create, Replace, Withdraw }

    /// <summary>
    /// La decisión al cambiar la forma de pago de una orden solicitada: <paramref name="hasPending"/> = ya hay una solicitud pendiente; <paramref name="pendingSameAsOrder"/>
    /// = esa solicitud pide la misma forma que ahora tiene la orden; <paramref name="differsFromClient"/> = la forma de la orden es distinta de la del cliente;
    /// <paramref name="canApprove"/> = quien la cambia tiene sales.payment.approve.
    /// <list type="bullet">
    /// <item>Volvió a la del cliente: se retira la pendiente (si hay).</item>
    /// <item>Distinta y quien la cambia puede aprobar: se retira la pendiente (su cambio manda) y no se pide nada.</item>
    /// <item>Distinta, sin poder aprobar: sin pendiente se crea; con una pendiente por OTRA forma se reemplaza; por la misma, nada.</item>
    /// </list>
    /// </summary>
    public static SyncAction Sync(bool hasPending, bool pendingSameAsOrder, bool differsFromClient, bool canApprove)
    {
        if (!differsFromClient || canApprove) return hasPending ? SyncAction.Withdraw : SyncAction.None;
        if (!hasPending) return SyncAction.Create;
        return pendingSameAsOrder ? SyncAction.None : SyncAction.Replace;
    }

    /// <summary>La nota con que se retira sola una solicitud al cambiar la forma de pago (según la acción y si quien la cambió puede aprobar).</summary>
    public static string AutoWithdrawNote(SyncAction action, bool canApprove)
        => action == SyncAction.Replace ? ReplacedNote : canApprove ? SupersededByApproverNote : BackToClientNote;

    /// <summary>Al rechazar, caducar o retirar, la orden vuelve a la forma de pago del perfil del cliente (la que se prellena): (forma, término del crédito).</summary>
    public static (string? Method, string? Term) RevertTarget(string? clientTerm) => SalesPaymentRules.Prefill(clientTerm);

    /// <summary>La consignación solo se queda si la forma a la que se vuelve es Consignación.</summary>
    public static bool KeepConsignment(bool isConsignment, string? revertMethod) => isConsignment && revertMethod == SalesPaymentMethods.Consignment;

    /// <summary>Etiqueta visible de una forma de pago: «Contra entrega: cheque» o «Crédito (30 días)»; vacía si no hay forma.</summary>
    public static string PaymentLabel(string? methodLabel, string? termLabel)
    {
        var m = string.IsNullOrWhiteSpace(methodLabel) ? string.Empty : methodLabel.Trim();
        if (string.IsNullOrWhiteSpace(termLabel)) return m;
        return m.Length == 0 ? termLabel.Trim() : $"{m} ({termLabel.Trim()})";
    }
}
