using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Teikem.Domain.Common;

namespace Teikem.Domain.Sales;

/// <summary>2026-12-30 — cómo protege el teléfono su llave privada (informativo: el servidor no lo puede comprobar).</summary>
public static class SalesDeviceKeyProtections
{
    public const string Biometric = "BIOMETRIC";
    public const string Pin = "PIN";
}

/// <summary>2026-12-30 — por qué se revocó una llave (SalesDeviceKey.RevokedReason; CHECK CK_SalesDeviceKey_Reason en el SQL).</summary>
public static class SalesDeviceKeyRevokedReasons
{
    /// <summary>El mismo teléfono se registró otra vez.</summary>
    public const string Replaced = "REPLACED";
    /// <summary>La quitó su dueño.</summary>
    public const string User = "USER";
    /// <summary>La quitó un administrador de usuarios.</summary>
    public const string Admin = "ADMIN";
    /// <summary>Se cambió o restableció la contraseña de la persona.</summary>
    public const string PasswordChanged = "PASSWORD_CHANGED";
    /// <summary>Se desactivó la cuenta de la persona.</summary>
    public const string UserDisabled = "USER_DISABLED";
    /// <summary>La persona dejó de ser miembro activo de la compañía.</summary>
    public const string Membership = "MEMBERSHIP";
}

/// <summary>
/// 2026-12-30 (pedido de Luis: los pedidos tomados sin señal suben solos) — la llave pública de un teléfono del vendedor. La privada nunca sale del teléfono: con ella firma
/// cada pedido al tomarlo y el servidor lo solicita sin pedir otra confirmación. No caduca: vale hasta que se revoca. Una sola activa por compañía, persona y teléfono
/// (UX_SalesDeviceKey_Active). Nunca DELETE.
/// </summary>
[AuditEntity(SalesDeviceKeyRules.EntityType)]
public class SalesDeviceKey : ITenantScoped
{
    public int SalesDeviceKeyId { get; set; }
    [NotAudited] public Guid PublicId { get; set; }
    public int TenantId { get; set; }
    public int UserId { get; set; }
    /// <summary>El identificador que el teléfono se da a sí mismo (estable mientras la app esté instalada).</summary>
    public string DeviceId { get; set; } = string.Empty;
    public string DeviceName { get; set; } = string.Empty;
    /// <summary>ECDSA P-256, SubjectPublicKeyInfo (DER) en base64.</summary>
    public string PublicKey { get; set; } = string.Empty;
    public string Protection { get; set; } = SalesDeviceKeyProtections.Pin;
    public DateTime CreatedAtUtc { get; set; }
    public DateTime? RevokedAtUtc { get; set; }
    public string? RevokedReason { get; set; }
}

/// <summary>2026-12-30 — reglas puras y mensajes de la llave del teléfono: validar el registro, la cadena canónica que firma la app y verificar la firma.</summary>
public static partial class SalesDeviceKeyRules
{
    /// <summary>EntityType de la bitácora (sembrado en la sección «Llave del teléfono» de logistica-db-update.sql).</summary>
    public const string EntityType = "SALES_DEVICE_KEY";

    public const int MaxDeviceId = 100;
    public const int MaxDeviceName = 100;

    public const string PasswordRequired = "Escriba su contraseña para registrar el teléfono.";
    public const string DeviceIdInvalid = "Indique el identificador del teléfono (hasta 100 caracteres).";
    public const string DeviceNameInvalid = "Indique el nombre del teléfono (hasta 100 caracteres).";
    public const string PublicKeyInvalid = "La llave pública del teléfono no es válida: se espera ECDSA P-256 (SPKI en base64).";
    public const string ProtectionInvalid = "La protección de la llave debe ser BIOMETRIC o PIN.";
    public const string AlreadyRegistered = "El teléfono se registró a la vez desde otra parte: vuelva a intentarlo.";
    public const string NotFoundWhat = "Llave del teléfono";

    // motivos por pedido (POST /sync/sales/orders)
    public const string SignatureInvalid = "La firma del teléfono no corresponde a este pedido: confírmelo con su contraseña o su huella.";
    public const string KeyRevoked = "La llave de este teléfono ya no vale: regístrelo otra vez o confirme el pedido con su contraseña o su huella.";
    public const string KeyNotRegistered = "Este teléfono no está registrado para firmar sus pedidos: regístrelo o confirme el pedido con su contraseña o su huella.";
    public const string ConfirmationRequired = "Confirme el envío de este pedido con su contraseña o su huella.";

    /// <summary>El comentario del historial de la orden que se solicitó con la firma del teléfono.</summary>
    public static string RequestedComment(string deviceName) => $"Solicitada con la firma del teléfono {deviceName}.";

    /// <summary>Texto obligatorio, recortado y con tope; null si no vale.</summary>
    public static string? Text(string? value, int max)
    {
        var v = value?.Trim();
        return string.IsNullOrEmpty(v) || v.Length > max ? null : v;
    }

    /// <summary>BIOMETRIC | PIN (sin distinguir mayúsculas); cualquier otra cosa = null.</summary>
    public static string? ParseProtection(string? value)
    {
        var v = value?.Trim().ToUpperInvariant();
        return v is SalesDeviceKeyProtections.Biometric or SalesDeviceKeyProtections.Pin ? v : null;
    }

    /// <summary>SubjectPublicKeyInfo de una llave EC P-256 (id-ecPublicKey, prime256v1) con el punto sin comprimir: 26 bytes fijos + 0x04 + X + Y = 91 bytes.</summary>
    private static readonly byte[] P256SpkiPrefix = Convert.FromHexString("3059301306072A8648CE3D020106082A8648CE3D03010703420004");
    private const int P256SpkiLength = 91;

    /// <summary>¿Es una llave pública ECDSA P-256 en SPKI, base64 estándar y sin espacios, con un punto válido de la curva?</summary>
    public static bool IsPublicKey(string? spkiBase64)
    {
        if (Decode(spkiBase64, P256SpkiLength) is not { } der || !der.AsSpan().StartsWith(P256SpkiPrefix)) return false;
        try
        {
            using var key = ECDsa.Create();
            key.ImportSubjectPublicKeyInfo(der, out var read);
            return read == der.Length;
        }
        catch (CryptographicException) { return false; }
    }

    /// <summary>El instante de la firma, tal como lo da <c>new Date().toISOString()</c>: UTC con milisegundos («2026-12-30T15:04:05.123Z»). Cualquier otra forma no vale.</summary>
    public static bool IsSignedAt(string? value)
        => value is not null && SignedAtRegex().IsMatch(value) && DateTime.TryParse(value, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out _);

    [GeneratedRegex(@"\A\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\z", RegexOptions.CultureInvariant)]
    private static partial Regex SignedAtRegex();

    /// <summary>
    /// La CADENA CANÓNICA que firma el teléfono (versión 1). Líneas separadas por «\n» (un solo carácter), sin salto al final, todo ASCII, en este orden exacto:
    /// <code>
    /// TEIKEM-SALES-ORDER-V1
    /// tenant:{id numérico de la compañía: tenantId de /me}
    /// user:{id numérico de la persona: userId de /me}
    /// order:{clientOrderKey}
    /// revision:{revision del pedido}
    /// client:{clientPublicId}
    /// line:{productPublicId}:{quantity}:{pendingQuantity}      ← una por línea, en el orden de lines
    /// signedAt:{signedAtUtc, el mismo texto que se manda}
    /// </code>
    /// Los UUID van en minúsculas y con guiones; las cantidades, siempre con tres decimales y punto (en JavaScript <c>q.toFixed(3)</c>); sin cantidad por confirmar,
    /// <c>0.000</c>. El servidor la arma con lo que quedó GUARDADO en la orden que va a solicitar, no con lo que llegó en la petición.
    /// <para>Las cantidades guardadas son DECIMAL(14,3) y la orden no acepta más de tres decimales (<see cref="SalesRules.QuantityError"/>): aquí nunca se redondea nada, y con hasta
    /// tres decimales <c>toFixed(3)</c> escribe exactamente lo mismo.</para>
    /// </summary>
    public static string Canonical(int tenantId, int userId, Guid clientOrderKey, int revision, Guid clientPublicId, IEnumerable<(Guid ProductPublicId, decimal Quantity, decimal Pending)> lines,
        string signedAtUtc)
    {
        var inv = CultureInfo.InvariantCulture;
        var sb = new StringBuilder("TEIKEM-SALES-ORDER-V1");
        sb.Append("\ntenant:").Append(tenantId.ToString(inv)).Append("\nuser:").Append(userId.ToString(inv)).Append("\norder:").Append(clientOrderKey.ToString("D"))
            .Append("\nrevision:").Append(revision.ToString(inv)).Append("\nclient:").Append(clientPublicId.ToString("D"));
        foreach (var (product, quantity, pending) in lines)
            sb.Append("\nline:").Append(product.ToString("D")).Append(':').Append(quantity.ToString("0.000", inv)).Append(':').Append(pending.ToString("0.000", inv));
        return sb.Append("\nsignedAt:").Append(signedAtUtc).ToString();
    }

    /// <summary>
    /// Verifica la firma: ECDSA P-256 con SHA-256 sobre los bytes UTF-8 de la cadena, en formato IEEE P1363 (r || s, exactamente 64 bytes) y base64 estándar. Una firma en DER
    /// (ASN.1) no vale. Nunca lanza: lo que no se puede leer es una firma inválida.
    /// </summary>
    public static bool Verify(string publicKeySpkiBase64, string canonical, string? signatureBase64)
    {
        if (Decode(signatureBase64, 64) is not { } signature || !IsPublicKey(publicKeySpkiBase64)) return false;
        try
        {
            using var key = ECDsa.Create();
            key.ImportSubjectPublicKeyInfo(Convert.FromBase64String(publicKeySpkiBase64), out _);
            return key.VerifyData(Encoding.UTF8.GetBytes(canonical), signature, HashAlgorithmName.SHA256, DSASignatureFormat.IeeeP1363FixedFieldConcatenation);
        }
        catch (CryptographicException) { return false; }
    }

    /// <summary>Base64 estándar (con su relleno, sin espacios ni base64url) de exactamente <paramref name="length"/> bytes; null si no lo es.</summary>
    private static byte[]? Decode(string? base64, int length)
    {
        if (base64 is null || base64.Length != (length + 2) / 3 * 4) return null;
        var buffer = new byte[length + 2];
        return Convert.TryFromBase64String(base64, buffer, out var written) && written == length && Convert.ToBase64String(buffer, 0, written) == base64 ? buffer[..written] : null;
    }
}
