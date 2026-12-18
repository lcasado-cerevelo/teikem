namespace Teikem.Infrastructure.Contracts;

// 2026-12-17 — «Correos enviados» (solo el administrador de la plataforma): consumo, límites, avisos y cuenta de Brevo (solo el NOMBRE de la variable).

/// <summary>
/// Una fila del consumo: período (AAAA-MM-DD por día o AAAA-MM por mes, UTC), compañía que mandó (null = sin compañía), cuenta de Brevo (nombre de la
/// variable, «Brevo:ApiKey» o «SMTP»), tipo de correo, destinatarios que cuentan contra el tope (salieron por Brevo), correos, destinatarios fallidos y los
/// que no cuentan (buzón local o sin llave).
/// </summary>
public sealed record EmailUsageRowDto(string Period, Guid? TenantPublicId, string? TenantName, string AccountKey, string Kind, int Recipients, int Messages, int Failed, int Uncounted);

public sealed record EmailUsageTotalsDto(long Recipients, long Messages, long Failed, long Uncounted);

public sealed record EmailUsageReportDto(DateOnly From, DateOnly To, string GroupBy, IReadOnlyList<EmailUsageRowDto> Rows, EmailUsageTotalsDto Totals);

/// <summary>Un límite con su estado en el período actual (consumo, porcentaje, primer día, día en que se reinicia y cuándo salió cada aviso).</summary>
public sealed record EmailUsageLimitDto(Guid PublicId, string Name, string Scope, Guid? TenantPublicId, string? TenantName, string? AccountKey, string Period, int Cap,
    bool IsActive, long Consumed, decimal Percent, DateOnly PeriodStart, DateOnly ResetsOn, DateTime? Alerted80AtUtc, DateTime? Alerted100AtUtc);

/// <summary>Alta o cambio de un límite. Scope PLATFORM | TENANT (con TenantPublicId) | BREVO_ACCOUNT (con AccountKey); Period DAY | WEEK | MONTH; Cap &gt; 0.</summary>
public sealed record EmailUsageLimitRequest(string? Name, string? Scope, Guid? TenantPublicId, string? AccountKey, string? Period, int? Cap, bool? IsActive = null);

public sealed record EmailUsageLimitActiveRequest(bool IsActive);

/// <summary>Un aviso enviado (o el 80 % cubierto por el 100 %: EmailStatus SUPERSEDED).</summary>
public sealed record EmailUsageAlertDto(long Id, Guid LimitPublicId, string LimitName, string Scope, string? TenantName, string? AccountKey, string Period, DateOnly PeriodStart,
    int Threshold, int Consumed, int Cap, DateTime CreatedAtUtc, int BellCount, int EmailsSent, int EmailsFailed, string EmailStatus);

/// <summary>
/// La cuenta de Brevo: el NOMBRE de la variable global (null = Brevo:ApiKey de la configuración) y el de cada compañía (null = hereda). Nunca la llave ni
/// ninguna parte de ella, ni si la variable existe.
/// </summary>
public sealed record BrevoAccountsDto(string? GlobalVariable, string FallbackAccount, IReadOnlyList<BrevoTenantAccountDto> Tenants);

/// <summary>Una compañía: su variable propia (null = hereda) y la cuenta que usa en efecto (su variable, la global o «Brevo:ApiKey»).</summary>
public sealed record BrevoTenantAccountDto(Guid TenantPublicId, string TenantName, bool TenantIsActive, string? Variable, string EffectiveAccount);

/// <summary>El nombre de la variable (vacío o null = quitar). Solo ^Brevo__[A-Za-z0-9_]{1,60}$.</summary>
public sealed record BrevoAccountVariableRequest(string? Variable);
