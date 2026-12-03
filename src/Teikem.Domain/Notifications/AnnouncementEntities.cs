using Teikem.Domain.Common;

namespace Teikem.Domain.Notifications;

public static class AnnouncementCodes
{
    /// <summary>EventCode de los avisos manuales en la bandeja (UserNotification.EventCode). No es un evento del catálogo: no se silencia.</summary>
    public const string EventCode = "ANNOUNCEMENT";
}

/// <summary>
/// Lote 54 — un aviso MANUAL que alguien con el permiso notifications.send envía a personas, a roles o a todos. No se responde. Cada
/// persona lo recibe como un aviso de su campanita (UserNotification con AnnouncementId); esta fila es el historial de lo enviado:
/// AudienceText = a quién (resumen legible), RecipientCount = cuántas personas lo recibieron. Nunca se edita ni se borra.
/// Mensajes bilingües F6: Title/Body son el texto principal (el único si se escribió un solo idioma; el español si se escribieron los dos);
/// TitleEn/BodyEn, opcionales, la versión en inglés. Con TitleEn, quien tiene el inglés como idioma preferido lo recibe en inglés y los demás el
/// principal; sin TitleEn, todos reciben el principal (lo guardado antes de F6 queda así, sin migrar).
/// </summary>
public class Announcement : ITenantScoped
{
    public long AnnouncementId { get; set; }
    public Guid PublicId { get; set; }
    public int TenantId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string? Body { get; set; }
    public string? TitleEn { get; set; }
    public string? BodyEn { get; set; }
    public int SentBy { get; set; }
    public DateTime SentAtUtc { get; set; }
    public bool ToAll { get; set; }
    public string AudienceText { get; set; } = string.Empty;
    public int RecipientCount { get; set; }
}
