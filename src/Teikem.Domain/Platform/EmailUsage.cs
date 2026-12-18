using System.Text.RegularExpressions;
using Teikem.Domain.Common;

namespace Teikem.Domain.Platform;

// 2026-12-17 — conteo de los correos que salen, límites con aviso al administrador de la plataforma y nombre de la variable de entorno de la llave de
// Brevo (pedidos de Luis). Las tablas del conteo, de los límites y de los avisos son de PLATAFORMA: no son de ninguna compañía, así que NO implementan
// ITenantScoped ni tienen una columna «TenantId» (la compañía que manda es SenderTenantId y la del límite ScopeTenantId). La de la cuenta de Brevo sí es
// «NULL = global» (IOptionallyTenantScoped). Solo las lee y escribe el administrador de la plataforma (política PlatformAdmin) y el contador central.
// Sección «2026-12-17» de Diseño/logistica-db-update.sql.

/// <summary>De dónde salió el correo (lo decide el contador central por el servicio que lo mandó; ver EmailUsageKindResolver en la infraestructura).</summary>
public static class EmailUsageKinds
{
    /// <summary>Correos de autenticación: código del primer ingreso, olvidé mi contraseña, bloqueo, MFA.</summary>
    public const string Auth = "AUTH";
    /// <summary>Invitación al portal del cliente.</summary>
    public const string PortalInvite = "PORTAL_INVITE";
    /// <summary>Avisos de las reglas (canal EMAIL del procesador de avisos).</summary>
    public const string Notification = "NOTIFICATION";
    /// <summary>Avisos y resúmenes a los clientes.</summary>
    public const string ClientNotice = "CLIENT_NOTICE";
    /// <summary>Avisos al consignatario.</summary>
    public const string ConsigneeNotice = "CONSIGNEE_NOTICE";
    /// <summary>Mensajes entre el cliente y su consignatario.</summary>
    public const string ConsigneeMessage = "CONSIGNEE_MESSAGE";
    /// <summary>Avisos del portal que escoge cada persona del portal.</summary>
    public const string PortalNotice = "PORTAL_NOTICE";
    /// <summary>Informes programados que salen por correo.</summary>
    public const string Report = "REPORT";
    /// <summary>Confirmar una computadora de confianza.</summary>
    public const string TrustedBrowser = "TRUSTED_BROWSER";
    /// <summary>Avisos de las redes de confianza.</summary>
    public const string TrustedNetwork = "TRUSTED_NETWORK";
    /// <summary>El aviso de este mismo módulo al administrador de la plataforma (se cuenta, pero nunca dispara otro aviso).</summary>
    public const string UsageAlert = "USAGE_ALERT";
    /// <summary>Cualquier otro (un servicio nuevo que todavía no está en la lista).</summary>
    public const string Other = "OTHER";

    public static readonly string[] All =
    {
        Auth, PortalInvite, Notification, ClientNotice, ConsigneeNotice, ConsigneeMessage, PortalNotice, Report, TrustedBrowser, TrustedNetwork, UsageAlert, Other,
    };
}

/// <summary>Por dónde salió: solo PROVIDER (Brevo, el proveedor real) cuenta contra los límites; LOCAL (Mailpit) y NONE (sin llave: solo log) se anotan aparte.</summary>
public static class EmailUsageChannels
{
    public const string Provider = "PROVIDER";
    public const string Local = "LOCAL";
    public const string None = "NONE";
    public static readonly string[] All = { Provider, Local, None };
}

/// <summary>Período de un límite: calendario en UTC (día; semana de lunes a domingo; mes).</summary>
public static class EmailUsagePeriods
{
    public const string Day = "DAY";
    public const string Week = "WEEK";
    public const string Month = "MONTH";
    public static readonly string[] All = { Day, Week, Month };
}

/// <summary>
/// Ámbito de un límite: toda la plataforma (todas las compañías y los correos sin compañía), una compañía, o una cuenta de Brevo (los correos que
/// salieron con la llave de una variable de entorno, sea de la compañía que sea).
/// </summary>
public static class EmailUsageScopes
{
    public const string Platform = "PLATFORM";
    public const string Tenant = "TENANT";
    public const string BrevoAccount = "BREVO_ACCOUNT";
    public static readonly string[] All = { Platform, Tenant, BrevoAccount };
}

/// <summary>Cómo terminó el correo del aviso al administrador de la plataforma.</summary>
public static class EmailUsageAlertEmailStatuses
{
    /// <summary>Le llegó a todos los administradores de la plataforma con correo.</summary>
    public const string Sent = "SENT";
    /// <summary>A alguno no le salió (Brevo sin cupo, error): la campana igual salió.</summary>
    public const string Failed = "FAILED";
    /// <summary>No había proveedor de correo o ningún administrador con correo.</summary>
    public const string Skipped = "SKIPPED";
    /// <summary>El 80 % quedó cubierto por el aviso del 100 % del mismo envío (se cruzaron los dos a la vez): no se manda aparte.</summary>
    public const string Superseded = "SUPERSEDED";
}

/// <summary>
/// Totales de un día (UTC) por compañía que manda (NULL = sin compañía, p. ej. el primer ingreso), cuenta de Brevo (nombre de la variable con que salió;
/// «Brevo:ApiKey» si cayó a la configuración; «SMTP» el buzón local), tipo de correo y canal. Solo números: ni contenido ni direcciones ni la llave. Un correo
/// a 5 personas suma 5 destinatarios y 1 correo. Un envío que falla suma a Failed* y no a Recipients/Messages.
/// </summary>
public class EmailUsageDay
{
    public long EmailUsageDayId { get; set; }
    public DateOnly UsageDate { get; set; }
    public int? SenderTenantId { get; set; }
    public string AccountKey { get; set; } = string.Empty;
    public string Kind { get; set; } = EmailUsageKinds.Other;
    public string Channel { get; set; } = EmailUsageChannels.Provider;
    public int Recipients { get; set; }
    public int Messages { get; set; }
    public int FailedRecipients { get; set; }
    public int FailedMessages { get; set; }
    public DateTime UpdatedAtUtc { get; set; }
}

/// <summary>Un límite de correos que define el administrador de la plataforma. Nunca DELETE: «eliminar» pone DeletedAtUtc (deja de verse y de avisar).</summary>
public class EmailUsageLimit
{
    public int EmailUsageLimitId { get; set; }
    public Guid PublicId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Scope { get; set; } = EmailUsageScopes.Platform;
    /// <summary>La compañía del límite (solo con Scope = TENANT).</summary>
    public int? ScopeTenantId { get; set; }
    /// <summary>La cuenta de Brevo del límite (nombre de la variable o «Brevo:ApiKey»; solo con Scope = BREVO_ACCOUNT).</summary>
    public string? ScopeAccountKey { get; set; }
    public string Period { get; set; } = EmailUsagePeriods.Day;
    /// <summary>Tope en destinatarios del período (entero &gt; 0).</summary>
    public int Cap { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAtUtc { get; set; }
    public int? CreatedBy { get; set; }
    public DateTime? UpdatedAtUtc { get; set; }
    public int? UpdatedBy { get; set; }
    public DateTime? DeletedAtUtc { get; set; }
    public int? DeletedBy { get; set; }
}

/// <summary>
/// Un aviso de un límite: UNO por límite, período (tipo y primer día) y umbral (80 o 100); el índice único lo garantiza aunque dos envíos crucen a la vez.
/// Guarda cuánto se llevaba y el tope de ese momento, a quién le llegó (campana y correo) y cómo terminó el correo.
/// </summary>
public class EmailUsageAlert
{
    public long EmailUsageAlertId { get; set; }
    public int EmailUsageLimitId { get; set; }
    public string Period { get; set; } = EmailUsagePeriods.Day;
    public DateOnly PeriodStart { get; set; }
    public int Threshold { get; set; }
    public int Consumed { get; set; }
    public int Cap { get; set; }
    public DateTime CreatedAtUtc { get; set; }
    /// <summary>Cuántos administradores de la plataforma recibieron la campana.</summary>
    public int BellCount { get; set; }
    public int EmailsSent { get; set; }
    public int EmailsFailed { get; set; }
    public string EmailStatus { get; set; } = EmailUsageAlertEmailStatuses.Skipped;
    public string? EmailError { get; set; }
}

/// <summary>
/// La cuenta de Brevo: el NOMBRE de la variable de entorno que tiene la llave (TenantId NULL = la de todas las compañías; con compañía = la suya, que pisa la
/// global). La llave NUNCA se guarda ni se muestra: el emisor lee la variable al enviar. ApiKeyVariable NULL = no pisa (hereda la global o la configuración).
/// </summary>
[AuditEntity(BrevoAccountRules.EntityTypeCode)]
public class BrevoAccountSetting : IOptionallyTenantScoped
{
    public int BrevoAccountSettingId { get; set; }
    public int? TenantId { get; set; }
    public string? ApiKeyVariable { get; set; }
    [NotAudited] public DateTime UpdatedAtUtc { get; set; }
    public int? UpdatedBy { get; set; }
}

/// <summary>Reglas puras del nombre de la variable de entorno de la llave de Brevo.</summary>
public static partial class BrevoAccountRules
{
    public const string EntityTypeCode = "BREVO_ACCOUNT_SETTING";
    /// <summary>Lo que anota el contador cuando la llave salió de la configuración (Brevo:ApiKey de appsettings o la variable Brevo__ApiKey de siempre).</summary>
    public const string ConfigAccountKey = "Brevo:ApiKey";
    /// <summary>Lo que anota el contador para el buzón local de desarrollo (Mailpit).</summary>
    public const string LocalAccountKey = "SMTP";
    public const string Prefix = "Brevo__";
    public const int MaxLength = 67;

    public const string VariableInvalidMessage = "El nombre de la variable no es válido: debe empezar con Brevo__ y seguir con 1 a 60 letras, números o guiones bajos (por ejemplo Brevo__ApiKey_Compania2).";
    public const string AccountRequiredMessage = "Escriba la cuenta de Brevo del límite (el nombre de la variable, o Brevo:ApiKey).";

    // \z y no $: «$» aceptaría un salto de línea al final
    [GeneratedRegex(@"^Brevo__[A-Za-z0-9_]{1,60}\z", RegexOptions.CultureInvariant)]
    private static partial Regex VariablePattern();

    /// <summary>true solo si es Brevo__ seguido de 1 a 60 letras, números o «_» (nada de ConnectionStrings__x, PATH, Brevo__../x ni espacios).</summary>
    public static bool IsValidVariable(string? name) => name is not null && VariablePattern().IsMatch(name);

    /// <summary>Vacío = null (quitar); con espacios a la orilla se recortan; lo demás se valida tal cual (distingue mayúsculas, como Windows no).</summary>
    public static string? Normalize(string? name) => string.IsNullOrWhiteSpace(name) ? null : name.Trim();

    /// <summary>Una cuenta válida para un límite: un nombre de variable válido o «Brevo:ApiKey».</summary>
    public static bool IsValidAccountKey(string? key) => key == ConfigAccountKey || IsValidVariable(key);

    /// <summary>La variable que aplica: la de la compañía si la tiene; si no, la global; si no, null (= la configuración).</summary>
    public static string? Effective(string? tenantVariable, string? globalVariable) => Normalize(tenantVariable) ?? Normalize(globalVariable);

    /// <summary>
    /// La llave y la cuenta con que sale un correo: la variable configurada si es válida y trae valor en el proceso (se lee en ese momento); si no, la de la
    /// configuración (Brevo:ApiKey). Devuelve la llave (puede ser null: sin llave) y la cuenta (nombre, nunca la llave).
    /// </summary>
    public static (string? Key, string AccountKey) Resolve(string? variable, Func<string, string?> readEnvironment, string? configKey)
    {
        if (IsValidVariable(variable) && readEnvironment(variable!) is { } v && !string.IsNullOrWhiteSpace(v)) return (v.Trim(), variable!);
        return (string.IsNullOrWhiteSpace(configKey) ? null : configKey.Trim(), ConfigAccountKey);
    }
}

/// <summary>Reglas puras de los límites (las prueba la unidad): período, porcentaje, umbrales una sola vez y validación.</summary>
public static class EmailUsageRules
{
    public const int WarningThreshold = 80;
    public const int FullThreshold = 100;
    public static readonly int[] Thresholds = { WarningThreshold, FullThreshold };

    public const int NameMaxLength = 100;
    public const int MaxCap = 10_000_000;
    /// <summary>Máximo de días de la consulta del consumo.</summary>
    public const int MaxRangeDays = 400;

    /// <summary>EventCode de la campana del administrador de la plataforma (UserNotification): se ve desde cualquier compañía.</summary>
    public const string BellEventCode = "PLATFORM_EMAIL_USAGE";
    /// <summary>A dónde lleva la campana: la pantalla «Correos enviados».</summary>
    public const string BellLinkUrl = "/platform/email-usage";

    public const string NameRequiredMessage = "El nombre del límite es obligatorio.";
    public const string NameTooLongMessage = "El nombre del límite admite como máximo 100 caracteres.";
    public const string ScopeInvalidMessage = "El ámbito no es válido: use PLATFORM (toda la plataforma), TENANT (una compañía) o BREVO_ACCOUNT (una cuenta de Brevo).";
    public const string TenantRequiredMessage = "Escoja la compañía del límite.";
    public const string TenantNotAllowedMessage = "Solo un límite de una compañía lleva compañía.";
    public const string AccountNotAllowedMessage = "Solo un límite de una cuenta de Brevo lleva cuenta.";
    public const string PeriodInvalidMessage = "El período no es válido: use DAY (día), WEEK (semana) o MONTH (mes).";
    public const string CapInvalidMessage = "El tope debe ser un número entero mayor que 0.";
    public const string CapTooBigMessage = "El tope admite como máximo 10,000,000 destinatarios.";
    public const string NameTakenMessage = "Ya hay un límite con ese nombre.";
    public const string RangeInvertedMessage = "La fecha «desde» no puede ser posterior a «hasta».";
    public const string RangeTooLongMessage = "El rango de fechas admite como máximo 400 días.";
    public const string GroupByInvalidMessage = "La agrupación no es válida: use DAY (por día) o MONTH (por mes).";

    /// <summary>Primer día del período que contiene <paramref name="day"/> (UTC): el mismo día; el lunes de su semana; el día 1 del mes.</summary>
    public static DateOnly PeriodStart(string period, DateOnly day) => period switch
    {
        EmailUsagePeriods.Week => day.AddDays(-(((int)day.DayOfWeek + 6) % 7)),
        EmailUsagePeriods.Month => new DateOnly(day.Year, day.Month, 1),
        _ => day,
    };

    /// <summary>Primer día del período SIGUIENTE (exclusivo): ahí se reinicia el conteo.</summary>
    public static DateOnly PeriodEndExclusive(string period, DateOnly start) => period switch
    {
        EmailUsagePeriods.Week => start.AddDays(7),
        EmailUsagePeriods.Month => start.AddMonths(1),
        _ => start.AddDays(1),
    };

    /// <summary>Porcentaje consumido con un decimal (sin tope = 0). Puede pasar de 100.</summary>
    public static decimal Percent(long consumed, int cap)
        => cap <= 0 ? 0m : Math.Round(consumed * 100m / cap, 1, MidpointRounding.AwayFromZero);

    /// <summary>true si <paramref name="consumed"/> llegó al <paramref name="threshold"/> % del tope (aritmética entera: 240 de 300 es el 80 %).</summary>
    public static bool Reached(long consumed, int cap, int threshold) => cap > 0 && consumed * 100L >= (long)threshold * cap;

    /// <summary>
    /// Los umbrales a los que se llegó y que todavía no se avisaron en este período (de menor a mayor). Lo ya avisado no se repite aunque el tope cambie:
    /// si se sube el tope después del 80 %, el 80 % no vuelve a salir en el mismo período; si se baja y ya se pasa, sale en la siguiente evaluación.
    /// </summary>
    public static IReadOnlyList<int> ToFire(long consumed, int cap, IEnumerable<int> alreadyAlerted)
    {
        var sent = alreadyAlerted.ToHashSet();
        return Thresholds.Where(t => !sent.Contains(t) && Reached(consumed, cap, t)).ToList();
    }

    /// <summary>
    /// De los umbrales por avisar, cuál se manda (el mayor) y cuáles quedan cubiertos por él (los menores: si un correo de grupo salta del 70 % al 105 %
    /// se manda un solo aviso, el del 100 %, y el 80 % queda anotado como cubierto).
    /// </summary>
    public static (int? Send, IReadOnlyList<int> Superseded) Pick(IReadOnlyList<int> toFire)
    {
        if (toFire.Count == 0) return (null, Array.Empty<int>());
        var max = toFire.Max();
        return (max, toFire.Where(t => t != max).ToList());
    }

    /// <summary>Las <paramref name="top"/> compañías que más mandaron (destinatarios; empate por nombre). Las filas sin compañía no entran.</summary>
    public static IReadOnlyList<(string Name, long Recipients)> TopTenants(IEnumerable<(string? Name, long Recipients)> rows, int top = 3)
        => rows.Where(r => !string.IsNullOrWhiteSpace(r.Name) && r.Recipients > 0)
            .GroupBy(r => r.Name!.Trim(), StringComparer.OrdinalIgnoreCase)
            .Select(g => (Name: g.First().Name!.Trim(), Recipients: g.Sum(x => x.Recipients)))
            .OrderByDescending(x => x.Recipients).ThenBy(x => x.Name, StringComparer.OrdinalIgnoreCase)
            .Take(Math.Max(0, top)).ToList();

    /// <summary>Normaliza a mayúsculas sin espacios (null si viene vacío).</summary>
    public static string? Code(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim().ToUpperInvariant();

    /// <summary>
    /// Valida un límite (lo que no depende de la base). Devuelve (campo, mensaje) del primer error o null. <paramref name="hasTenant"/> = vino una compañía;
    /// <paramref name="accountKey"/> = la cuenta de Brevo (solo con BREVO_ACCOUNT).
    /// </summary>
    public static (string Field, string Message)? Validate(string? name, string? scope, bool hasTenant, string? accountKey, string? period, int? cap)
    {
        var n = name?.Trim() ?? string.Empty;
        if (n.Length == 0) return ("name", NameRequiredMessage);
        if (n.Length > NameMaxLength) return ("name", NameTooLongMessage);
        var s = Code(scope);
        if (s is null || !EmailUsageScopes.All.Contains(s)) return ("scope", ScopeInvalidMessage);
        if (s == EmailUsageScopes.Tenant && !hasTenant) return ("tenantPublicId", TenantRequiredMessage);
        if (s != EmailUsageScopes.Tenant && hasTenant) return ("tenantPublicId", TenantNotAllowedMessage);
        var account = BrevoAccountRules.Normalize(accountKey);
        if (s == EmailUsageScopes.BrevoAccount && account is null) return ("accountKey", BrevoAccountRules.AccountRequiredMessage);
        if (s == EmailUsageScopes.BrevoAccount && !BrevoAccountRules.IsValidAccountKey(account)) return ("accountKey", BrevoAccountRules.VariableInvalidMessage);
        if (s != EmailUsageScopes.BrevoAccount && account is not null) return ("accountKey", AccountNotAllowedMessage);
        var p = Code(period);
        if (p is null || !EmailUsagePeriods.All.Contains(p)) return ("period", PeriodInvalidMessage);
        if (cap is not > 0) return ("cap", CapInvalidMessage);
        if (cap > MaxCap) return ("cap", CapTooBigMessage);
        return null;
    }
}
