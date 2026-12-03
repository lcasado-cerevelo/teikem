using System.Globalization;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Analytics;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Analytics;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Localization;
using Teikem.Infrastructure.Persistence;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Lote 92 (P12) — arma el correo de un informe programado: título, período, la tabla (hasta ReportScheduleRules.MaxRows filas, con una nota si hay más) y la fila de totales. Todo el texto de datos va codificado
/// para HTML. Los importes salen con dos decimales y las fechas en la zona de la compañía (mismo formato en los dos idiomas).
/// Mensajes bilingües F3 (G1): el texto fijo del correo (período, «sin datos», sí/no y la nota de filas) sale en el idioma <c>lang</c> («es» o «en»; cualquier
/// otro valor = español), que es el de quien lo va a leer. El asunto no lleva palabras (compañía · informe · fecha) y no cambia.
/// </summary>
public static class ReportEmailBuilder
{
    private static bool En(string? lang) => string.Equals(lang, PreferredLanguageRules.English, StringComparison.OrdinalIgnoreCase);

    public static string RangeLabel(string? mode, string? lang = PreferredLanguageRules.Spanish) => (mode, En(lang)) switch
    {
        (DateRangeModes.Last7, false) => "Últimos 7 días",
        (DateRangeModes.Last7, true) => "Last 7 days",
        (DateRangeModes.Last30, false) => "Últimos 30 días",
        (DateRangeModes.Last30, true) => "Last 30 days",
        (DateRangeModes.ThisMonth, false) => "Este mes",
        (DateRangeModes.ThisMonth, true) => "This month",
        (_, false) => "Todo el historial",
        (_, true) => "All history",
    };

    public static string Subject(string companyName, string reportName, DateOnly today) => $"{companyName} · {reportName} · {today:yyyy-MM-dd}";

    /// <summary>Texto del período sin datos.</summary>
    public static string NoDataText(string? lang) => En(lang) ? "There is no data for the period." : "No hay datos en el período.";

    /// <summary>Nota cuando el informe tiene más filas de las que caben en el correo.</summary>
    public static string MoreRowsText(int shown, int total, string? lang)
        => En(lang) ? $"Showing {shown} of {total} rows. See the rest in Teikem." : $"Se muestran {shown} de {total} filas. Vea el resto en Teikem.";

    public static string FormatValue(object? v, ReportColumn col, TimeZoneInfo zone, string? lang = PreferredLanguageRules.Spanish)
    {
        switch (v)
        {
            case null: return string.Empty;
            case bool b: return b ? (En(lang) ? "Yes" : "Sí") : "No";
            case DateTime dt:
            {
                var local = TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(dt, DateTimeKind.Utc), zone);
                return local.TimeOfDay == TimeSpan.Zero ? local.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) : local.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture);
            }
            case DateOnly d: return d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            case decimal m: return col.IsMoney ? m.ToString("C2", CultureInfo.GetCultureInfo("en-US")) : m.ToString("0.##", CultureInfo.InvariantCulture);
            case double or float: return Convert.ToDecimal(v, CultureInfo.InvariantCulture).ToString(col.IsMoney ? "C2" : "0.##", CultureInfo.GetCultureInfo("en-US"));
            case IFormattable f: return col.IsMoney ? f.ToString("C2", CultureInfo.GetCultureInfo("en-US")) : f.ToString(null, CultureInfo.InvariantCulture);
            default: return v.ToString() ?? string.Empty;
        }
    }

    public static string Html(string companyName, string reportName, string rangeMode, ReportRunResultDto result, TimeZoneInfo zone, string? lang = PreferredLanguageRules.Spanish)
    {
        // solo se codifican los caracteres especiales de HTML: las tildes viajan tal cual (el correo va en UTF-8)
        static string E(string? s) => (s ?? string.Empty).Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;").Replace("\"", "&quot;").Replace("'", "&#39;");
        var sb = new StringBuilder();
        sb.Append("<div style=\"font-family:Arial,Helvetica,sans-serif;color:#1b2430;font-size:14px\">");
        sb.Append($"<h2 style=\"margin:0 0 4px\">{E(reportName)}</h2>");
        sb.Append($"<p style=\"margin:0 0 14px;color:#5b6573\">{E(companyName)} · {E(RangeLabel(rangeMode, lang))}</p>");
        if (result.Rows.Count == 0)
        {
            sb.Append($"<p>{E(NoDataText(lang))}</p></div>");
            return sb.ToString();
        }
        sb.Append("<table style=\"border-collapse:collapse;width:100%\"><thead><tr>");
        foreach (var c in result.Columns)
            sb.Append($"<th style=\"text-align:{(IsNumber(c) ? "right" : "left")};padding:6px 8px;border-bottom:2px solid #d5dbe3;background:#f3f5f8;white-space:nowrap\">{E(c.Label)}</th>");
        sb.Append("</tr></thead><tbody>");
        foreach (var row in result.Rows)
        {
            sb.Append("<tr>");
            foreach (var c in result.Columns)
            {
                row.TryGetValue(c.Key, out var v);
                sb.Append($"<td style=\"text-align:{(IsNumber(c) ? "right" : "left")};padding:5px 8px;border-bottom:1px solid #e6eaf0\">{E(FormatValue(v, c, zone, lang))}</td>");
            }
            sb.Append("</tr>");
        }
        if (result.Totals is { Count: > 0 })
        {
            sb.Append("<tr>");
            foreach (var c in result.Columns)
            {
                result.Totals.TryGetValue(c.Key, out var v);
                sb.Append($"<td style=\"text-align:{(IsNumber(c) ? "right" : "left")};padding:6px 8px;font-weight:bold;border-top:2px solid #d5dbe3\">{E(FormatValue(v, c, zone, lang))}</td>");
            }
            sb.Append("</tr>");
        }
        sb.Append("</tbody></table>");
        if (result.Total > result.Rows.Count)
            sb.Append($"<p style=\"color:#5b6573\">{E(MoreRowsText(result.Rows.Count, result.Total, lang))}</p>");
        sb.Append("</div>");
        return sb.ToString();
    }

    private static bool IsNumber(ReportColumn c) => c.Type == DataFieldType.Number || c.IsMoney;
}

/// <summary>
/// Mensajes bilingües F3 (G1) — resultado del envío de un informe programado (ReportDefinition.LastDeliveryMessage y la respuesta de «Enviar ahora»).
/// Se GUARDAN en español (la llave del traductor, §6.5 del plan: lo guardado no se migra) y se traducen AL MOSTRARLOS al idioma de quien los ve, con
/// <see cref="ReportDeliveryDisplay.Localize"/>. Sus traducciones viven en Localization/en/informes-y-avisos.json.
/// </summary>
public static class ReportDeliveryMessages
{
    /// <summary>El mismo texto que ConsigneeNoticeService.EmailNotConfiguredMessage (ya traducido).</summary>
    public const string EmailNotConfiguredMessage = "El envío de correo no está configurado.";
    public const string OwnerInactiveMessage = "El dueño del informe ya no está activo.";
    public static string RunFailedMessage(string detail) => $"No se pudo correr el informe: {detail}";
    public static string SentMessage(int recipients, int rows) => $"Enviado a {recipients} destinatario(s) con {rows} fila(s).";
    public static string SendFailedMessage(string recipients) => $"No se pudo enviar a: {recipients}";
    /// <summary>Prefijo del resultado de «Enviar ahora».</summary>
    public static string ManualMessage(string message) => $"Manual: {message}";
}

/// <summary>
/// Mensajes bilingües F3 (G1) — muestra el resultado guardado de un envío de informe en el idioma de la petición. Los textos compuestos
/// («Manual: …», «No se pudo correr el informe: …») se traducen por partes: el envoltorio con su plantilla y lo de adentro aparte (el mensaje de la
/// excepción de dominio que impidió correrlo, también con el traductor). Lo que no tiene traducción (o se recortó a 400 caracteres) sale tal cual.
/// </summary>
public static class ReportDeliveryDisplay
{
    private const string Slot = "\u2063";   // separador invisible: no aparece en los textos reales

    public static string? Localize(string? message, string? lang, IMessageLocalizer? localizer)
    {
        if (string.IsNullOrEmpty(message) || localizer is null || !string.Equals(lang, PreferredLanguageRules.English, StringComparison.OrdinalIgnoreCase)) return message;
        var manual = ReportDeliveryMessages.ManualMessage(string.Empty);
        if (message.StartsWith(manual, StringComparison.Ordinal))
            return Wrap(localizer, ReportDeliveryMessages.ManualMessage(Slot), Localize(message[manual.Length..], lang, localizer)!, lang!);
        var runFailed = ReportDeliveryMessages.RunFailedMessage(string.Empty);
        if (message.StartsWith(runFailed, StringComparison.Ordinal))
            return Wrap(localizer, ReportDeliveryMessages.RunFailedMessage(Slot), localizer.Localize(message[runFailed.Length..], lang!), lang!);
        return localizer.Localize(message, lang!);
    }

    private static string Wrap(IMessageLocalizer localizer, string spanishWithSlot, string inner, string lang)
    {
        var wrapper = localizer.Localize(spanishWithSlot, lang);
        return wrapper.Contains(Slot, StringComparison.Ordinal) ? wrapper.Replace(Slot, inner, StringComparison.Ordinal) : spanishWithSlot.Replace(Slot, inner, StringComparison.Ordinal);
    }
}

/// <summary>
/// Lote 92 (P12) — envío de los informes programados por correo. El trabajo `REPORT_DELIVERY` (cada 5 minutos, por compañía) llama RunDueAsync: por cada informe activo, propio de un usuario (no de sistema), con programación y
/// destinatarios, mira si ya pasó su última ocurrencia (hora local de la compañía) desde el último envío; si toca, lo corre COMO SU DUEÑO (con sus permisos, su visibilidad y su alcance de datos de almacenes y clientes), arma el
/// correo y lo manda a cada destinatario. El resultado queda en el informe (LastDeliveryStatus: SENT, SKIPPED sin correo configurado o dueño inactivo, FAILED si algún destinatario falló); un informe se intenta una vez por
/// ocurrencia, no en cada pasada del trabajo. «Enviar ahora» (SendNowAsync) lo manda ya, sin tocar la programación. Un informe que falla no impide a los demás.
/// <para>Mensajes bilingües F3 (G1, regla «¿quién va a leer esto?» §6.4): el correo sale en el idioma de quien lo lee. Cada destinatario que es el correo de una
/// persona con usuario en Teikem recibe el informe en SU idioma preferido (<see cref="ILanguageResolver.ForUserAsync"/>); un correo suelto, en el del DUEÑO del
/// informe (y, si no, el de la compañía). Los destinatarios se agrupan por idioma: el informe se corre y el correo se arma UNA vez por idioma (no por persona),
/// con <c>TenantContext.Lang</c> de ese grupo para que las etiquetas de columna y los catálogos salgan en ese idioma. Importes y fechas no cambian de formato.
/// El resultado (LastDeliveryMessage) se guarda en español y se traduce al mostrarlo (<see cref="ReportDeliveryDisplay"/>).</para>
/// </summary>
public sealed class ReportDeliveryService(TeikemDbContext db, ITenantContext tenant, ITenantClock clock, AnalyticsService analytics, ITransactionalEmailSender email,
    ILanguageResolver languages, IMessageLocalizer? localizer = null)
{
    private TenantContext T => (TenantContext)tenant;

    /// <summary>Envía los informes que ya tocan. Devuelve cuántos se enviaron, cuántos se omitieron y cuántos fallaron.</summary>
    public async Task<(int Sent, int Skipped, int Failed)> RunDueAsync(CancellationToken ct)
    {
        var reports = await db.ReportDefinitions.AsTracking()
            .Where(r => r.IsActive && !r.IsSystem && r.ScheduleCron != null && r.DeliveryEmails != null && r.OwnerUserId != null).ToListAsync(ct);
        int sent = 0, skipped = 0, failed = 0;
        var now = clock.UtcNow;
        foreach (var r in reports)
        {
            if (ReportScheduleRules.TryParse(r.ScheduleCron) is not { } schedule) continue;
            if (r.LastDeliveryUtc is null)
            {
                r.LastDeliveryUtc = now;   // programación vieja sin base: empieza a contar desde ahora
                continue;
            }
            if (ReportScheduleRules.DueOccurrenceUtc(schedule, r.LastDeliveryUtc, now, clock.Zone) is not DateTime occurrence) continue;
            var result = await DeliverAsync(r, ct);
            r.LastDeliveryUtc = occurrence;
            r.LastDeliveryStatus = result.Status;
            r.LastDeliveryMessage = Trim(result.Message);
            switch (result.Status)
            {
                case ReportScheduleRules.StatusSent: sent++; break;
                case ReportScheduleRules.StatusSkipped: skipped++; break;
                default: failed++; break;
            }
        }
        await db.SaveChangesAsync(ct);
        return (sent, skipped, failed);
    }

    /// <summary>
    /// «Enviar ahora»: manda el informe a sus destinatarios en este momento. No cambia la programación ni el «último envío»; sí deja el resultado en el informe
    /// (en español). La respuesta la lee quien pulsó el botón: su mensaje sale en el idioma de la petición.
    /// </summary>
    public async Task<ReportDeliveryResultDto> SendNowAsync(int reportId, CancellationToken ct)
    {
        var r = await db.ReportDefinitions.AsTracking().Include(x => x.Shares).FirstOrDefaultAsync(x => x.ReportDefinitionId == reportId && x.IsActive, ct)
                ?? throw new NotFoundException("Vista", reportId);
        if (r.IsSystem) throw new ValidationException("report", ReportScheduleRules.SystemReportMessage);
        var caller = tenant.UserId;
        if (r.OwnerUserId != caller && !r.Shares.Any(s => s.CanEdit && s.UserId == caller)) throw new ForbiddenException("No tiene permiso para enviar este informe.");
        if (r.OwnerUserId is null) throw new ValidationException("report", ReportScheduleRules.NoOwnerMessage);
        if (string.IsNullOrWhiteSpace(r.DeliveryEmails)) throw new ValidationException("deliveryEmails", ReportScheduleRules.NoScheduleMessage);
        var result = await DeliverAsync(r, ct);
        r.LastDeliveryStatus = result.Status;
        r.LastDeliveryMessage = Trim(ReportDeliveryMessages.ManualMessage(result.Message ?? string.Empty));
        await db.SaveChangesAsync(ct);
        return result with { Message = ReportDeliveryDisplay.Localize(result.Message, tenant.Lang, localizer) };
    }

    private async Task<ReportDeliveryResultDto> DeliverAsync(Domain.Analytics.ReportDefinition r, CancellationToken ct)
    {
        var recipients = ReportScheduleRules.ParseEmails(r.DeliveryEmails);
        if (recipients.Count == 0) return new ReportDeliveryResultDto(ReportScheduleRules.StatusSkipped, ReportScheduleRules.NoScheduleMessage, recipients, 0);
        if (!email.IsConfigured) return new ReportDeliveryResultDto(ReportScheduleRules.StatusSkipped, ReportDeliveryMessages.EmailNotConfiguredMessage, recipients, 0);
        var ownerId = r.OwnerUserId!.Value;
        var ownerActive = await db.Users.AsNoTracking().AnyAsync(u => u.Id == ownerId && u.IsActive, ct);
        if (!ownerActive) return new ReportDeliveryResultDto(ReportScheduleRules.StatusSkipped, ReportDeliveryMessages.OwnerInactiveMessage, recipients, 0);

        var scope = await db.UserDataScopes.AsNoTracking().Where(s => s.UserId == ownerId).Select(s => new { Entity = s.ScopeEntity!.InternalCode, s.ScopeId }).ToListAsync(ct);
        var warehouses = scope.Where(s => s.Entity == EntityTypes.Warehouse).Select(s => s.ScopeId).ToList();
        var clients = scope.Where(s => s.Entity == EntityTypes.Client).Select(s => s.ScopeId).ToList();
        var company = await db.Tenants.AsNoTracking().Where(t => t.TenantId == r.TenantId).Select(t => t.Name).FirstOrDefaultAsync(ct) ?? "Teikem";
        var groups = await LanguageGroupsAsync(recipients, ownerId, r.TenantId, ct);
        var mode = ReportScheduleRules.IsValidRange(r.DeliveryRangeMode) ? ReportScheduleRules.NormalizeRange(r.DeliveryRangeMode) : ReportScheduleRules.DefaultRange;

        // el informe se corre una vez por idioma, todas antes de mandar nada: si no se puede correr, no sale ningún correo
        var runs = new List<(string Lang, IReadOnlyList<string> To, ReportRunResultDto Result)>();
        var (prevWh, prevCl, prevAdmin, prevLang) = (T.ScopedWarehouseIds, T.ScopedClientIds, T.IsPlatformAdmin, T.Lang);
        using (T.As(r.TenantId, ownerId))
        {
            T.ScopedWarehouseIds = warehouses.Count > 0 ? warehouses : null;
            T.ScopedClientIds = clients.Count > 0 ? clients : null;
            T.IsPlatformAdmin = false;
            try
            {
                foreach (var (lang, to) in groups)
                {
                    T.Lang = lang;
                    runs.Add((lang, to, await analytics.RunReportAsync(r.ReportDefinitionId, new ReportRunRequest(mode, null, null, 0, ReportScheduleRules.MaxRows), ct)));
                }
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
            catch (Exception ex) when (ex is NotFoundException or ForbiddenException or ValidationException or InvalidOperationException)
            {
                return new ReportDeliveryResultDto(ReportScheduleRules.StatusFailed, ReportDeliveryMessages.RunFailedMessage(ex.Message), recipients, 0);
            }
            finally
            {
                (T.ScopedWarehouseIds, T.ScopedClientIds, T.IsPlatformAdmin, T.Lang) = (prevWh, prevCl, prevAdmin, prevLang);
            }
        }

        var failed = new List<string>();
        foreach (var (lang, to, result) in runs)
        {
            // Mensajes bilingües F5 (K1): asunto y título con el nombre en el idioma del grupo (solo cambia si el informe es de sistema; uno propio, tal cual)
            var name = localizer.ShowName(r, lang);
            var subject = ReportEmailBuilder.Subject(company, name, clock.Today);
            var html = ReportEmailBuilder.Html(company, name, mode, result, clock.Zone, lang);
            foreach (var address in to)
            {
                try { await email.SendAsync(address, null, subject, html, ct, company); }
                catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
                catch (Exception) { failed.Add(address); }
            }
        }
        var rows = runs.Count == 0 ? 0 : runs[0].Result.Rows.Count;
        failed = recipients.Where(failed.Contains).ToList();   // en el orden de los destinatarios
        return failed.Count == 0
            ? new ReportDeliveryResultDto(ReportScheduleRules.StatusSent, ReportDeliveryMessages.SentMessage(recipients.Count, rows), recipients, rows)
            : new ReportDeliveryResultDto(ReportScheduleRules.StatusFailed, ReportDeliveryMessages.SendFailedMessage(string.Join(", ", failed)), recipients, rows);
    }

    /// <summary>
    /// Destinatarios agrupados por idioma («es»/«en»), en el orden en que aparece cada idioma en la lista. Un correo que es el de una persona con usuario en
    /// Teikem (el activo primero; si hay varias cuentas con el mismo correo, la de id menor) usa su idioma preferido; uno suelto, el del dueño del informe
    /// (que a su vez cae al de la compañía). El idioma es de la persona, no de la compañía (F2), así que no se exige que sea miembro de esta compañía.
    /// </summary>
    private async Task<List<(string Lang, IReadOnlyList<string> To)>> LanguageGroupsAsync(IReadOnlyList<string> recipients, int ownerId, int tenantId, CancellationToken ct)
    {
        var ownerLang = await languages.ForUserAsync(ownerId, tenantId, ct: ct);
        var normalized = recipients.Select(e => e.Trim().ToUpperInvariant()).Distinct().ToList();
        var users = await db.Users.IgnoreQueryFilters().AsNoTracking().Where(u => u.NormalizedEmail != null && normalized.Contains(u.NormalizedEmail))
            .Select(u => new { u.Id, u.NormalizedEmail, u.IsActive }).ToListAsync(ct);
        var userByEmail = users.GroupBy(u => u.NormalizedEmail!, StringComparer.Ordinal)
            .ToDictionary(g => g.Key, g => g.OrderByDescending(u => u.IsActive).ThenBy(u => u.Id).First().Id, StringComparer.Ordinal);
        var langByUser = new Dictionary<int, string>();
        var groups = new List<(string Lang, List<string> To)>();
        foreach (var address in recipients)
        {
            var lang = ownerLang;
            if (userByEmail.TryGetValue(address.Trim().ToUpperInvariant(), out var userId))
            {
                if (!langByUser.TryGetValue(userId, out var own)) langByUser[userId] = own = await languages.ForUserAsync(userId, tenantId, ct: ct);
                lang = own;
            }
            var group = groups.FindIndex(g => g.Lang == lang);
            if (group < 0) groups.Add((lang, new List<string> { address }));
            else groups[group].To.Add(address);
        }
        return groups.Select(g => (g.Lang, (IReadOnlyList<string>)g.To)).ToList();
    }

    private static string? Trim(string? s) => s is null ? null : s.Length <= 400 ? s : s[..400];
}
