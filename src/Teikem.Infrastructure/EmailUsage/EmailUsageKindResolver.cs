using System.Diagnostics;
using Teikem.Domain.Platform;

namespace Teikem.Infrastructure.EmailUsage;

/// <summary>
/// 2026-12-17 — de qué tipo es un correo, sin tocar los servicios que lo mandan: el contador mira la pila de llamadas en el momento del envío (antes del
/// primer await, así que el servicio que llamó está en ella) y busca el primer tipo conocido. Un servicio nuevo que no esté en la lista cuenta como OTHER
/// (se agrega aquí). Un servicio puede decirlo explícitamente con <c>EmailSendContext.Use(kind: …)</c>, que gana sobre la pila. El costo (una pila por
/// correo) es despreciable frente a un envío por la red.
/// </summary>
public static class EmailUsageKindResolver
{
    /// <summary>Nombre del tipo (clase) que manda el correo → tipo de correo.</summary>
    public static readonly IReadOnlyDictionary<string, string> ByCaller = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        ["AuthService"] = EmailUsageKinds.Auth,
        ["EmailInvitationSender"] = EmailUsageKinds.PortalInvite,
        ["EmailChannelSender"] = EmailUsageKinds.Notification,
        ["ClientNotificationService"] = EmailUsageKinds.ClientNotice,
        ["ConsigneeNoticeService"] = EmailUsageKinds.ConsigneeNotice,
        ["ConsigneeMessagingService"] = EmailUsageKinds.ConsigneeMessage,
        ["PortalNoticePrefService"] = EmailUsageKinds.PortalNotice,
        ["ReportDeliveryService"] = EmailUsageKinds.Report,
        ["TrustedBrowserService"] = EmailUsageKinds.TrustedBrowser,
        ["TrustedNetworkService"] = EmailUsageKinds.TrustedNetwork,
        ["EmailUsageAlertService"] = EmailUsageKinds.UsageAlert,
    };

    /// <summary>El tipo según los nombres de las clases de la pila, del más cercano al más lejano (puro: lo prueba la unidad).</summary>
    public static string FromTypeNames(IEnumerable<string?> typeNames)
    {
        foreach (var name in typeNames)
            if (name is not null && ByCaller.TryGetValue(name, out var kind)) return kind;
        return EmailUsageKinds.Other;
    }

    /// <summary>
    /// El tipo según la pila actual (los métodos async aparecen como su máquina de estados: se toma la clase que la contiene). Se recorre solo la cadena
    /// LÓGICA de quien llama: al primer marco de System.Threading / System.Threading.Tasks (la reanudación de un await) se corta, porque debajo quedan los
    /// marcos de lo que terminó antes (una continuación que corre en línea), no de quien manda este correo.
    /// </summary>
    public static string FromCurrentStack()
    {
        try
        {
            var frames = new StackTrace(1, false).GetFrames();
            return FromFrames(frames.Take(80).Select(f => f.GetMethod()?.DeclaringType).Select(t => (t?.Namespace, OwnerName(t))));
        }
        catch
        {
            return EmailUsageKinds.Other;
        }
    }

    /// <summary>Como <see cref="FromTypeNames"/>, pero se detiene en el primer marco de la reanudación de un await (puro: lo prueba la unidad).</summary>
    public static string FromFrames(IEnumerable<(string? Namespace, string? Owner)> frames)
        => FromTypeNames(frames.TakeWhile(f => f.Namespace is not ("System.Threading" or "System.Threading.Tasks")).Select(f => f.Owner));

    /// <summary>La clase «de verdad»: la máquina de estados de un async (&lt;SendAsync&gt;d__3) o una lambda viven anidadas en ella.</summary>
    public static string? OwnerName(Type? type)
    {
        while (type is not null && type.Name.Contains('<') && type.DeclaringType is not null) type = type.DeclaringType;
        return type?.Name;
    }
}
