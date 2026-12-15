using Teikem.Domain.Constants;

namespace Teikem.Infrastructure.Notifications;

/// <summary>
/// Lote 258 — códigos de los eventos de aviso de la autorización de ventas a clientes con vencido. Con el prefijo SALES_ caen en el grupo «Ventas» de Reglas de aviso
/// (<see cref="NotificationEventCategories.Of"/>). Hasta 60 caracteres (columna EventCode).
/// </summary>
public static class SalesAuthEventCodes
{
    /// <summary>Un vendedor pidió autorizar una orden de un cliente bloqueado por vencido (lo reciben quienes autorizan y las personas de la ruta del cliente).</summary>
    public const string Requested = "SALES_AUTH_REQUESTED";
    /// <summary>La solicitud se autorizó, se rechazó o caducó (lo recibe el vendedor que la pidió).</summary>
    public const string Decided = "SALES_AUTH_DECIDED";
    /// <summary>2026-12-15: un vendedor sometió una orden con un término de pago distinto del cliente (lo reciben quienes tienen sales.payment.approve).</summary>
    public const string PaymentTermRequested = "SALES_PAYTERM_REQUESTED";
    /// <summary>2026-12-15: el cambio de término de pago se aprobó, se rechazó o caducó (lo recibe el vendedor que lo pidió).</summary>
    public const string PaymentTermDecided = "SALES_PAYTERM_DECIDED";

    public static readonly string[] All = { Requested, Decided, PaymentTermRequested, PaymentTermDecided };

    /// <summary>El evento de «pedida» o «resuelta» según la clase de la solicitud.</summary>
    public static string RequestedOf(string kind) => kind == Teikem.Domain.Sales.SalesAuthCodes.KindPaymentTerm ? PaymentTermRequested : Requested;
    public static string DecidedOf(string kind) => kind == Teikem.Domain.Sales.SalesAuthCodes.KindPaymentTerm ? PaymentTermDecided : Decided;
}

/// <summary>Lote 258 — claves de los destinatarios del evento (Kind CONTEXT) de los avisos de la autorización. Nunca van al cliente.</summary>
public static class SalesAuthContextRecipients
{
    /// <summary>
    /// «Quienes autorizan y las personas de la ruta del cliente»: los usuarios activos con orders.overdue_override ∪ el titular, los apoyos y el vendedor preferido de
    /// la ruta del cliente, SIN repetir usuarios ni correos (SalesAuthQueries.NoticeRecipientsAsync).
    /// </summary>
    public const string Authorizers = "AUTHORIZERS_AND_ROUTE";
    /// <summary>«Vendedor que pidió la autorización» (SalesOrderAuthRequest.RequestedBy), solo si es persona activa.</summary>
    public const string Requester = "REQUESTER";
    /// <summary>2026-12-15: «Quienes aprueban los cambios de término de pago»: los usuarios activos con sales.payment.approve, sin repetir usuarios ni correos.</summary>
    public const string PaymentTermApprovers = "PAYMENT_TERM_APPROVERS";
}

/// <summary>
/// Lote 258 — los eventos de la autorización de ventas con vencido. Se publican desde SalesAuthorizationService (en la misma transacción de la operación) y desde el
/// trabajo SALES_AUTH_EXPIRY (caducidad). Los destinatarios los calcula el código (CONTEXT) y el contenido lo arma SalesAuthNoticeContent al enviar, en el idioma de
/// cada destinatario. Teikem administra UNA regla por evento (NotificationRule con ScopeKey propio, como las integraciones) con los canales campana (APP) y correo y el
/// destinatario del evento; se crea sola la primera vez y el administrador la puede ajustar en Sistema → Reglas de aviso (p. ej. apagar el correo). Ambos son
/// peticiones o respuestas a una petición: no se pueden silenciar.
/// </summary>
public sealed class SalesAuthEventProvider : INotificationEventProvider
{
    public const string RequestedLinkTemplate = "/sales-orders?tab=authorizations&request={requestPublicId}";
    public const string DecidedLinkTemplate = "/sales-orders?order={orderPublicId}";

    private static NotificationVariable[] Base(params NotificationVariable[] extra) => new[]
    {
        new NotificationVariable("orderNumber", "Número de la orden", "Order number", "OV-00040"),
        new NotificationVariable("client", "Cliente", "Customer", "Farmacia Central"),
        new NotificationVariable("total", "Total de la orden", "Order total", "$1,250.00"),
        new NotificationVariable("requestPublicId", "Identificador de la solicitud", "Request identifier", "6f9619ff8b86d011b42d00c04fc964ff"),
        new NotificationVariable("orderPublicId", "Identificador de la orden", "Order identifier", "0f8fad5bd9cb469fa16570867728950e"),
    }.Concat(extra).ToArray();

    public IEnumerable<NotificationEventDef> Events { get; } = new[]
    {
        new NotificationEventDef(
            SalesAuthEventCodes.Requested, ModuleKeys.SalesOrders, "Orden de venta por autorizar (cliente con vencido)", "Sales order to authorize (client with overdue)",
            Base(
                new NotificationVariable("overdue", "Vencido del cliente", "Client's overdue", "$830.00"),
                new NotificationVariable("oldestDays", "Días de la factura más vieja", "Days of the oldest invoice", "45"),
                new NotificationVariable("seller", "Quién la pidió", "Who asked", "Ana Pérez"),
                new NotificationVariable("note", "Nota del vendedor", "Sales rep's note", "El cliente paga el viernes."),
                new NotificationVariable("expiresAt", "Caduca", "Expires", "12/10/2026 3:30 PM")),
            IsOptional: false, LinkTemplate: RequestedLinkTemplate,
            "Orden {orderNumber} por autorizar: {client} tiene vencido", "Order {orderNumber} to authorize: {client} has overdue invoices",
            "{seller} pide autorizar la orden {orderNumber} de {client} por {total}. El cliente tiene {overdue} vencido (la factura más vieja lleva {oldestDays} días). {note} Caduca el {expiresAt}.",
            "{seller} asks to authorize order {orderNumber} for {client} for {total}. The client has {overdue} overdue (the oldest invoice is {oldestDays} days past due). {note} It expires on {expiresAt}.",
            ContextRecipients: new[]
            {
                new NotificationContextRecipientDef(SalesAuthContextRecipients.Authorizers, "Quienes autorizan el vencido y las personas de la ruta del cliente (sin repetir)",
                    "Overdue authorizers and the client's route people (no repeats)", IsDefault: true),
            }),
        new NotificationEventDef(
            SalesAuthEventCodes.Decided, ModuleKeys.SalesOrders, "Autorización de una orden con vencido resuelta", "Authorization of an order with overdue resolved",
            Base(
                new NotificationVariable("result", "Resultado (aprobada, rechazada o caducada)", "Result (approved, rejected or expired)", "rechazada"),
                new NotificationVariable("resultCode", "Código del resultado", "Result code", "REJECTED"),
                new NotificationVariable("decidedBy", "Quién la resolvió", "Who resolved it", "Luis Rivera"),
                new NotificationVariable("detail", "Detalle (motivo o qué sigue)", "Detail (reason or what's next)", "Motivo: el cliente debe pagar antes.")),
            IsOptional: false, LinkTemplate: DecidedLinkTemplate,
            "Autorización de la orden {orderNumber}: {result}", "Authorization of order {orderNumber}: {result}",
            "La solicitud de autorización de la orden {orderNumber} de {client} ({total}) quedó {result}. {detail}",
            "The authorization request for order {orderNumber} for {client} ({total}) was {result}. {detail}",
            ContextRecipients: new[]
            {
                new NotificationContextRecipientDef(SalesAuthContextRecipients.Requester, "Vendedor que pidió la autorización", "Sales rep who asked for the authorization",
                    IsDefault: true),
            }),
        // 2026-12-15 (requerimiento 2): el cambio de término de pago de una orden ya solicitada
        new NotificationEventDef(
            SalesAuthEventCodes.PaymentTermRequested, ModuleKeys.SalesOrders, "Cambio de término de pago por aprobar", "Payment term change to approve",
            Base(
                new NotificationVariable("requestedTerm", "Término pedido", "Requested term", "Crédito (30 días)"),
                new NotificationVariable("clientTerm", "Término del cliente", "Client's term", "Contra entrega: cheque"),
                new NotificationVariable("seller", "Quién lo pidió", "Who asked", "Ana Pérez"),
                new NotificationVariable("note", "Motivo del vendedor", "Sales rep's reason", "Cliente de 10 años, siempre paga a tiempo."),
                new NotificationVariable("expiresAt", "Caduca", "Expires", "12/10/2026 3:30 PM")),
            IsOptional: false, LinkTemplate: RequestedLinkTemplate,
            "Orden {orderNumber}: cambio de término de pago por aprobar", "Order {orderNumber}: payment term change to approve",
            "{seller} pide cambiar el término de pago de la orden {orderNumber} de {client} ({total}) a {requestedTerm}; el del cliente es {clientTerm}. Motivo: {note} La orden ya está solicitada, pero no se despacha ni se factura hasta que se apruebe. Caduca el {expiresAt}.",
            "{seller} asks to change the payment term of order {orderNumber} for {client} ({total}) to {requestedTerm}; the client's is {clientTerm}. Reason: {note} The order is already requested, but it is not dispatched or invoiced until approved. It expires on {expiresAt}.",
            ContextRecipients: new[]
            {
                new NotificationContextRecipientDef(SalesAuthContextRecipients.PaymentTermApprovers, "Quienes aprueban los cambios de término de pago (sin repetir)",
                    "Payment term change approvers (no repeats)", IsDefault: true),
            }),
        new NotificationEventDef(
            SalesAuthEventCodes.PaymentTermDecided, ModuleKeys.SalesOrders, "Cambio de término de pago resuelto", "Payment term change resolved",
            Base(
                new NotificationVariable("requestedTerm", "Término pedido", "Requested term", "Crédito (30 días)"),
                new NotificationVariable("result", "Resultado (aprobado, rechazado o caducado)", "Result (approved, rejected or expired)", "rechazado"),
                new NotificationVariable("resultCode", "Código del resultado", "Result code", "REJECTED"),
                new NotificationVariable("decidedBy", "Quién lo resolvió", "Who resolved it", "Luis Rivera"),
                new NotificationVariable("detail", "Detalle (motivo o qué sigue)", "Detail (reason or what's next)", "Motivo: el cliente no tiene crédito.")),
            IsOptional: false, LinkTemplate: DecidedLinkTemplate,
            "Término de pago de la orden {orderNumber}: {result}", "Payment term of order {orderNumber}: {result}",
            "El cambio de término de pago de la orden {orderNumber} de {client} ({total}) a {requestedTerm} quedó {result}. {detail}",
            "The payment term change of order {orderNumber} for {client} ({total}) to {requestedTerm} was {result}. {detail}",
            ContextRecipients: new[]
            {
                new NotificationContextRecipientDef(SalesAuthContextRecipients.Requester, "Vendedor que pidió el cambio", "Sales rep who asked for the change", IsDefault: true),
            }),
    };
}
