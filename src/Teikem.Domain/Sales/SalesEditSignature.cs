using Teikem.Domain.Common;

namespace Teikem.Domain.Sales;

/// <summary>
/// 2026-12-30 (pedido de Luis) — editar la orden de OTRO vendedor: solo quien tiene sales.editothers (por omisión la oficina de ventas y el administrador; al supervisor se
/// le puede dar) y firmando ESA orden con su contraseña (POST /sales-orders/{id}/edit-signature), con las mismas reglas que «Enviar pedido». Reglas puras y mensajes: el
/// manual y la FAQ los citan tal cual.
/// </summary>
public static class SalesEditSignatureRules
{
    /// <summary>EntityType de las firmas en la bitácora (sembrado en la sección del 2026-12-30 de logistica-db-update.sql).</summary>
    public const string EntityType = "SALES_ORDER_SIGNATURE";

    /// <summary>
    /// Cuánto vale una firma, en minutos: alcanza para revisar y guardar la orden sin firmar en cada acción, y es corto para que una computadora desatendida no quede
    /// autorizada. Solo vale para esa orden y esa persona. Es una constante a propósito (no un ajuste por compañía).
    /// </summary>
    public const int ValidMinutes = 15;

    /// <summary>403 sales_edit_others_forbidden: ve la orden de otro vendedor, pero no tiene sales.editothers.</summary>
    public const string EditOthersForbidden = "Solo quien tiene permiso para editar órdenes de otro vendedor puede hacerlo.";
    /// <summary>403 edit_signature_required (y 400 en password si la firma llega sin contraseña).</summary>
    public const string SignatureRequired = "Firme con su contraseña para editar la orden de otro vendedor.";

    public const string EditOthersForbiddenCode = "sales_edit_others_forbidden";
    public const string SignatureRequiredCode = "edit_signature_required";

    /// <summary>Hasta cuándo vale una firma hecha en <paramref name="signedAtUtc"/>.</summary>
    public static DateTime ExpiresAt(DateTime signedAtUtc) => signedAtUtc.AddMinutes(ValidMinutes);

    /// <summary>Lo que queda en la bitácora de la orden ($reason) en cada cambio hecho con la firma.</summary>
    public static string AuditNote(string user) => $"{user} la cambió firmando con su contraseña (orden de otro vendedor).";
}

/// <summary>
/// 2026-12-30 — una firma de edición: quién (UserId) firmó con su contraseña para editar la orden de otro vendedor (SalesOrderId), cuándo y hasta cuándo vale
/// (<see cref="SalesEditSignatureRules.ValidMinutes"/>). Cada firma es una fila nueva; no se edita. Solo se va con su orden cuando se borra un borrador vacío.
/// </summary>
[AuditEntity(SalesEditSignatureRules.EntityType)]
public class SalesOrderEditSignature : ITenantScoped
{
    public int SalesOrderEditSignatureId { get; set; }
    public int TenantId { get; set; }
    public int SalesOrderId { get; set; }
    public int UserId { get; set; }
    public DateTime SignedAtUtc { get; set; }
    public DateTime ExpiresAtUtc { get; set; }
}
