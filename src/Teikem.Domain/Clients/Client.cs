using Teikem.Domain.Catalogs;
using Teikem.Domain.Common;

namespace Teikem.Domain.Clients;

/// <summary>
/// Cliente del operador logístico (el que contrata). Sus direcciones viven en Location por tipo y dueño:
/// CORPORATE = física, BILLING = postal (NULL = misma que la física), PICKUP/BOTH = almacenes / puntos de recogido,
/// DELIVERY = consignatarios. DefaultPickupLocationId apunta a una de sus direcciones activas (corporativa, postal, PICKUP o BOTH); NULL = se recoge en la corporativa.
/// Numeración (Lote 2): quién asigna el número de orden/factura y los patrones (NULL = patrón por defecto del sistema).
/// </summary>
[AuditEntity(Constants.EntityTypes.Client)]
public class Client : ITenantScoped, ISoftDeletable, IHasStatus, IAuditStamped
{
    public int ClientId { get; set; }
    [NotAudited] public Guid PublicId { get; set; }
    public int TenantId { get; set; }
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? LegalName { get; set; }
    public string? TaxId { get; set; }
    public decimal? CreditLimit { get; set; }
    public int? PaymentTermLookupId { get; set; }
    public int? CurrencyLookupId { get; set; }
    public int StatusCodeId { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAtUtc { get; set; }
    public int? CreatedBy { get; set; }
    public DateTime? UpdatedAtUtc { get; set; }
    public int? UpdatedBy { get; set; }
    [NotAudited] public byte[]? RowVersion { get; set; }

    // --- Lote 2 ---
    /// <summary>Dirección del cliente (corporativa, postal, PICKUP o BOTH) donde se recoge por defecto; NULL = en la dirección corporativa.</summary>
    public int? DefaultPickupLocationId { get; set; }
    public bool ClientAssignsOrderNumber { get; set; }
    /// <summary>Lote 116: el cliente prendió los avisos a sus consignatarios (solo a los que marcó); NoticeLang = idioma de los avisos al cliente y a sus consignatarios
    /// (es/en; desde 2026-12-02 NOT NULL DEFAULT 'es': un cliente nuevo toma el de la compañía si no se le pone uno; lo cambian el cliente en su portal y el personal con clients.update).</summary>
    public bool NotifyConsignee { get; set; }
    /// <summary>Hora local (0–23) a la que le sale el resumen único del día de los avisos (transporte y almacén). NULL = la de la compañía por omisión (18).</summary>
    public int? NoticeDigestHour { get; set; }
    public string NoticeLang { get; set; } = Teikem.Domain.Common.PreferredLanguageRules.Spanish;
    public bool ClientAssignsInvoiceNumber { get; set; }
    /// <summary>Servicio y paquete que la entrada rápida de envíos ya trae puestos para este cliente (NULL = los de la compañía). Dictado de Luis, 2026-10-21.</summary>
    public int? DefaultServiceTypeLookupId { get; set; }
    public int? DefaultPackageTypeLookupId { get; set; }
    public string? OrderNumberFormat { get; set; }
    public string? InvoiceNumberFormat { get; set; }
    public string? PackageNumberFormat { get; set; }

    // --- Lote 43 (F-G1, 2026-10-12) ---
    /// <summary>
    /// «Imprimir la factura automáticamente»: bandera por cliente (el que manda, sender). Solo se guarda por ahora: la impresión de la
    /// factura todavía no existe (llega con facturación); apagada por defecto.
    /// </summary>
    public bool AutoPrintInvoice { get; set; }

    // --- Lote 48 (2026-10-14) ---
    /// <summary>
    /// «Imprimir los labels automáticamente»: bandera por cliente (sender). Al guardar una orden de este cliente en la pantalla de órdenes,
    /// sus labels (uno por paquete) salen solos aunque el interruptor «Label al guardar» de la estación esté apagado. Apagada por defecto.
    /// </summary>
    public bool AutoPrintLabels { get; set; }

    // --- Lote 156 (2026-10-20): lo que el cliente puede crear solo desde su portal (todas apagadas por defecto; las enciende el administrador de la compañía) ---
    /// <summary>El cliente crea sus propios productos desde el portal.</summary>
    public bool PortalCanCreateProducts { get; set; }
    /// <summary>El cliente crea sus avisos de llegada (órdenes de recibo) desde el portal.</summary>
    public bool PortalCanCreateArrivals { get; set; }
    /// <summary>El cliente crea sus avisos de salida desde el portal.</summary>
    public bool PortalCanCreateExits { get; set; }

    // --- 2026-10-23 (app del chofer) ---
    /// <summary>La entrega de sus envíos desde la app del chofer EXIGE la firma de quien recibe / una foto (apagadas: opcionales). Por cliente, como en Colavora.</summary>
    public bool RequireDeliverySignature { get; set; }
    public bool RequireDeliveryPhoto { get; set; }

    // --- Lote 222 (P2 del pedido de vendedores) ---
    /// <summary>Registro de comerciante (SURI, Puerto Rico).</summary>
    public string? MerchantRegistration { get; set; }
    /// <summary>Regla de envío del cliente: NULL = usa la de la compañía; FREE = no se le cobra; OWN = regla propia (ShippingCharge y, opcional, ShippingFreeFrom).</summary>
    public string? ShippingMode { get; set; }
    public decimal? ShippingCharge { get; set; }
    public decimal? ShippingFreeFrom { get; set; }
    /// <summary>Someter un pedido de este cliente exige el nombre y la firma dibujada de quien lo autoriza (al lado de «Exige la firma de quien recibe»).</summary>
    public bool RequireOrderSignature { get; set; }

    // --- Lote 225 (P5 del pedido de vendedores) ---
    /// <summary>Cuándo (UTC) quedó el cliente como ya mandado a QuickBooks (al marcar o confirmar su primera factura). NULL = nuevo para QuickBooks (salvo que traiga el campo «Código QuickBooks» de la migración).</summary>
    public DateTime? QuickBooksSentAt { get; set; }

    // --- Lote 238 (análisis de ventas) ---
    /// <summary>Representante de ventas asignado (SalesRep). La venta del cliente (sus facturas y su historial importado) es de este representante. NULL = sin representante.</summary>
    public int? SalesRepId { get; set; }

    // --- Lote 244 (Lote A del plan de rutas) ---
    /// <summary>Ruta de venta DIRECTA del cliente (SalesRoute). NULL = hereda la de su representante (SalesRepId); sin ninguna de las dos = «Sin ruta».</summary>
    public int? SalesRouteId { get; set; }
    /// <summary>
    /// Vendedor preferido (usuario de Teikem): se propone primero como vendedor de sus órdenes y recibe sus avisos. Al asignarlo debe ser persona activa de la ruta del
    /// cliente (un cliente sin ruta no admite preferido); si después deja de serlo no se bloquea nada y la ficha lo señala.
    /// </summary>
    public int? PreferredSalesUserId { get; set; }

    // --- Lote 245 (Lote B del plan: cadenas de clientes) ---
    /// <summary>
    /// Cadena del cliente (ClientChain): una sola; NULL = sin cadena. Se cambia solo por PUT /api/v1/client-chains/by-client/{id} o desde la ficha de la cadena
    /// (sales.chain), nunca en el perfil. No tiene que ver con la ruta (SalesRouteId). En la base la FK es compuesta (ChainId, TenantId).
    /// </summary>
    public int? ChainId { get; set; }

    // --- Lote 249 (Lote E: modificaciones de órdenes de venta) ---
    /// <summary>
    /// Segunda aprobación de las modificaciones de las órdenes de este cliente: NULL = hereda de la compañía (Tenant.SalesChange*). Modo 'NONE' | 'ALWAYS' |
    /// 'ABOVE_AMOUNT' (con monto > 0) y si el adjunto es obligatorio; el cliente manda sobre la compañía (CK_Client_SalesChangeApproval en SQL).
    /// </summary>
    public string? SalesChangeApprovalMode { get; set; }
    public decimal? SalesChangeApprovalAmount { get; set; }
    public bool? SalesChangeAttachmentRequired { get; set; }

    // --- Lote 256 (ruta del vendedor en campo) ---
    /// <summary>
    /// Ubicación conocida del cliente (grados, 6 decimales). La pone la llegada MANUAL de un vendedor («Llegué a un cliente»; GeoSource FIELD_VISIT); la visita
    /// guarda la anterior. NULL = sin ubicación. No es el GeoPoint de Location (direcciones de recogida y entrega).
    /// </summary>
    public decimal? GeoLatitude { get; set; }
    public decimal? GeoLongitude { get; set; }
    [NotAudited] public DateTime? GeoUpdatedAtUtc { get; set; }
    public int? GeoUpdatedBy { get; set; }
    public string? GeoSource { get; set; }

    // --- Lote 257 (cuentas por cobrar y morosidad) ---
    /// <summary>
    /// Excepción del cliente al bloqueo por vencido: 'INHERIT' (por omisión: el modo de la compañía) | 'WARN' | 'BLOCK' | 'NEVER' (nunca bloquear ni avisar). El cliente
    /// manda sobre la compañía (con la compañía en OFF y el cliente en BLOCK, se bloquea a ese cliente). CHECK CK_Client_OverdueGuard en el SQL.
    /// </summary>
    public string OverdueGuard { get; set; } = "INHERIT";

    // --- 2026-12-30 (parte 2 de docs/empaques-y-venta-por-paquete-diseno.md, 4.5) ---
    /// <summary>
    /// Qué precio se le da: 'LOWEST' (por omisión) = el más bajo que le aplique; 'OWN' = «Precio del cliente»: el producto que está en SU lista vigente va a ese precio aunque
    /// haya otro más bajo o una oferta (PricePolicyCodes). CHECK CK_Client_PricePolicy en el SQL.
    /// </summary>
    public string PricePolicy { get; set; } = Sales.PricePolicyCodes.Lowest;

    // --- Lote 263 (despacho por orden) ---
    /// <summary>
    /// Zona de despacho FORZADA del cliente (DispatchZone de la compañía; NULL = la que dé el código postal y el pueblo del consignatario). Gana sobre la resolución por
    /// dirección en sus órdenes de venta de entrega (SalesOrderZoneResolver). Se cambia en PATCH /clients/{id}/profile (forcedDispatchZoneCode / clearForcedDispatchZone).
    /// </summary>
    public int? ForcedDispatchZoneId { get; set; }

    public StatusCode? Status { get; set; }
    public LookupCode? PaymentTerm { get; set; }
    public LookupCode? Currency { get; set; }
    public Location? DefaultPickupLocation { get; set; }
    public ICollection<ClientContact> Contacts { get; set; } = new List<ClientContact>();
    public ICollection<Contract> Contracts { get; set; } = new List<Contract>();
    public ICollection<Location> Locations { get; set; } = new List<Location>();
}

/// <summary>
/// Persona de contacto del cliente. Sus teléfonos/correos son ContactPoint con OwnerEntity CLIENT_CONTACT.
/// No lleva TenantId: se alcanza SIEMPRE a través de su Client (filtrado por tenant), nunca por id suelto.
/// </summary>
[AuditEntity(Constants.EntityTypes.ClientContact)]
public class ClientContact : ISoftDeletable
{
    public int ClientContactId { get; set; }
    public int ClientId { get; set; }
    public string FullName { get; set; } = string.Empty;
    public string? Role { get; set; }
    public bool IsPrimary { get; set; }
    public bool IsActive { get; set; } = true;
    /// <summary>
    /// Lote 243 (adelantada del Lote D, plan §3.4): «Recibe avisos por correo». El contacto recibe la copia al cliente de los
    /// avisos por correo (p. ej. la orden de venta al solicitarla). No exige que tenga correo (la web lo señala); un contacto
    /// inactivo sale de los avisos aunque siga marcado.
    /// </summary>
    public bool ReceivesEmailNotifications { get; set; }

    public Client? Client { get; set; }
}
