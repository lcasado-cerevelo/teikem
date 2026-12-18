using System.Globalization;
using System.Net;
using Teikem.Domain.Platform;

namespace Teikem.Infrastructure.EmailUsage;

/// <summary>Lo que dice un aviso de un límite (puro: lo prueba la unidad). Fechas en AAAA-MM-DD (calendario UTC), números con separador de miles.</summary>
public sealed record EmailUsageAlertFacts(
    string LimitName,
    string Scope,
    string? TenantName,
    string? AccountKey,
    string Period,
    DateOnly PeriodStart,
    DateOnly ResetsOn,
    int Threshold,
    long Consumed,
    int Cap,
    IReadOnlyList<(string Name, long Recipients)> TopTenants);

/// <summary>
/// 2026-12-17 — el título (campana y asunto del correo) y el texto del aviso al administrador de la plataforma, en español o en inglés según su idioma. Dice
/// qué límite, QUÉ COMPAÑÍA (o «toda la plataforma», o la cuenta de Brevo por el nombre de su variable, nunca la llave), el porcentaje, cuánto se lleva del
/// tope, el período, cuándo se reinicia y, si el límite no es de una compañía, las 3 compañías que más mandaron en el período.
/// </summary>
public static class EmailUsageAlertText
{
    public static (string Title, string Body) Build(EmailUsageAlertFacts f, string lang)
    {
        var en = string.Equals(lang, "en", StringComparison.OrdinalIgnoreCase);
        var who = Who(f, en);
        var pct = EmailUsageRules.Percent(f.Consumed, f.Cap).ToString("0.#", CultureInfo.InvariantCulture);
        var used = f.Consumed.ToString("N0", CultureInfo.InvariantCulture);
        var cap = f.Cap.ToString("N0", CultureInfo.InvariantCulture);
        var from = f.PeriodStart.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var to = f.ResetsOn.AddDays(-1).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var reset = f.ResetsOn.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var top = f.TopTenants.Count == 0 ? null
            : string.Join(", ", f.TopTenants.Select(t => $"{t.Name} ({t.Recipients.ToString("N0", CultureInfo.InvariantCulture)})"));
        if (en)
        {
            var title = $"Emails: “{f.LimitName}” reached {f.Threshold}% ({who})";
            var body = $"The limit “{f.LimitName}” ({who}) is at {used} of {cap} recipients ({pct}%) this {PeriodEn(f.Period)}, from {from} to {to}. It resets on {reset} (UTC).";
            if (top is not null) body += $" Companies that sent the most: {top}.";
            if (f.Threshold >= EmailUsageRules.FullThreshold) body += " Emails may stop going out if the provider runs out of quota.";
            return (Cut(title, 200), Cut(body, 1000));
        }
        else
        {
            var title = $"Correos: «{f.LimitName}» llegó al {f.Threshold} % ({who})";
            var body = $"El límite «{f.LimitName}» ({who}) lleva {used} de {cap} destinatarios ({pct} %) en {PeriodEs(f.Period)}, del {from} al {to}. Se reinicia el {reset} (UTC).";
            if (top is not null) body += $" Las compañías que más enviaron: {top}.";
            if (f.Threshold >= EmailUsageRules.FullThreshold) body += " Los correos pueden dejar de salir si el proveedor se queda sin cupo.";
            return (Cut(title, 200), Cut(body, 1000));
        }
    }

    /// <summary>El cuerpo del correo: el texto en párrafos y, si hay dirección de la web, el enlace a «Correos enviados».</summary>
    public static string Html(string body, string lang, string? webBaseUrl)
    {
        var html = "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#111827\">" + WebUtility.HtmlEncode(body) + "</p>";
        if (Uri.TryCreate(webBaseUrl?.Trim().TrimEnd('/'), UriKind.Absolute, out var b) && (b.Scheme == Uri.UriSchemeHttps || b.Scheme == Uri.UriSchemeHttp))
        {
            var link = WebUtility.HtmlEncode(b.ToString().TrimEnd('/') + EmailUsageRules.BellLinkUrl);
            var label = string.Equals(lang, "en", StringComparison.OrdinalIgnoreCase) ? "Open “Emails sent”" : "Abrir «Correos enviados»";
            html += $"<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px\"><a href=\"{link}\">{WebUtility.HtmlEncode(label)}</a></p>";
        }
        return html;
    }

    private static string Who(EmailUsageAlertFacts f, bool en) => f.Scope switch
    {
        EmailUsageScopes.Tenant => string.IsNullOrWhiteSpace(f.TenantName) ? (en ? "a company" : "una compañía") : f.TenantName!,
        EmailUsageScopes.BrevoAccount => en ? $"Brevo account {f.AccountKey}" : $"cuenta de Brevo {f.AccountKey}",
        _ => en ? "the whole platform" : "toda la plataforma",
    };

    private static string PeriodEs(string period) => period switch
    {
        EmailUsagePeriods.Week => "la semana",
        EmailUsagePeriods.Month => "el mes",
        _ => "el día",
    };

    private static string PeriodEn(string period) => period switch
    {
        EmailUsagePeriods.Week => "week",
        EmailUsagePeriods.Month => "month",
        _ => "day",
    };

    private static string Cut(string s, int max) => s.Length <= max ? s : s[..max];
}
