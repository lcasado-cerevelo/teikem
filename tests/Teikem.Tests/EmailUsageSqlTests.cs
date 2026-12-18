using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Teikem.Domain.Platform;
using Teikem.Infrastructure;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.EmailUsage;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-17 — correos enviados contra SQL Server REAL: base desechable (Teikem_mail_&lt;guid&gt;) con los tres scripts de Diseño/ y el DI real; se borra al
/// terminar y se omite sin TEIKEM_TEST_SQLSERVER. El emisor de verdad es un correo FALSO que solo guarda lo que le llega (nunca Brevo, nunca red); el contador
/// central y el aviso son los reales.
/// </summary>
public sealed class EmailUsageSqlFixture : IAsyncLifetime
{
    public string? ConnectionString { get; private set; }
    private string? _database;
    public ServiceProvider? Provider { get; private set; }
    public CapturingSender Mail { get; } = new();

    public sealed class CapturingSender : ITransactionalEmailSender
    {
        private readonly List<EmailMessage> _sent = new();
        public IReadOnlyList<EmailMessage> Sent { get { lock (_sent) return _sent.ToList(); } }
        public bool IsConfigured => true;
        public Task SendAsync(string toEmail, string? toName, string subject, string htmlContent, CancellationToken ct, string? companyName = null)
            => SendAsync(new EmailMessage(toEmail, toName, subject, htmlContent, companyName), ct);
        public Task SendAsync(EmailMessage message, CancellationToken ct) { lock (_sent) _sent.Add(message); return Task.CompletedTask; }
        public void Clear() { lock (_sent) _sent.Clear(); }
    }

    public async Task InitializeAsync()
    {
        var server = Environment.GetEnvironmentVariable(TenantIsolationSqlServerFixture.EnvVar);
        if (string.IsNullOrWhiteSpace(server)) return;
        _database = "Teikem_mail_" + Guid.NewGuid().ToString("N")[..12];
        ConnectionString = new SqlConnectionStringBuilder(server) { InitialCatalog = _database }.ConnectionString;
        try
        {
            var design = Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño");
            var runner = new SqlScriptRunner(ConnectionString, NullLogger.Instance);
            await runner.EnsureDatabaseAsync();
            await runner.ApplyAsync(new List<SqlScript>
            {
                new("logistica-db-estructura.sql", Path.Combine(design, "logistica-db-estructura.sql")),
                new("logistica-db-seed.sql", Path.Combine(design, "logistica-db-seed.sql")),
                DatabaseInitializer.UpdateScript(design),
            });
            var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:Teikem"] = ConnectionString,
                ["Jwt:Issuer"] = "pruebas", ["Jwt:Audience"] = "pruebas", ["Jwt:SigningKey"] = new string('k', 48),
            }).Build();
            var services = new ServiceCollection();
            services.AddLogging();
            services.AddSingleton<IConfiguration>(config);
            services.AddTeikemInfrastructure(config);
            // el emisor de verdad es el correo FALSO, envuelto por el contador real (igual que en producción envuelve a Brevo)
            services.RemoveAll<ITransactionalEmailSender>();
            services.AddTransient<ITransactionalEmailSender>(sp => new CountingEmailSender(Mail, sp.GetRequiredService<IEmailUsageRecorder>(),
                sp.GetRequiredService<IBrevoAccountDirectory>(), () => sp.GetService<ITenantContext>()?.TenantId, sp.GetRequiredService<ILogger<CountingEmailSender>>()));
            Provider = services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true });
        }
        catch
        {
            await DisposeAsync();
            throw;
        }
    }

    /// <summary>Una «petición» como la compañía <paramref name="tenantId"/> (o sin compañía).</summary>
    public (AsyncServiceScope Scope, TenantContext Tenant) Scope(int? tenantId, int? userId = null, bool platformAdmin = false)
    {
        var scope = Provider!.CreateAsyncScope();
        var t = scope.ServiceProvider.GetRequiredService<TenantContext>();
        (t.TenantId, t.UserId, t.IsAuthenticated, t.IsPlatformAdmin) = (tenantId, userId, userId is not null, platformAdmin);
        return (scope, t);
    }

    public async Task<object?> ScalarAsync(string sql)
    {
        await using var c = new SqlConnection(ConnectionString);
        await c.OpenAsync();
        await using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        return await cmd.ExecuteScalarAsync();
    }

    public async Task<int> CountAsync(string sql) => Convert.ToInt32(await ScalarAsync(sql));

    public async Task ExecAsync(string sql)
    {
        await using var c = new SqlConnection(ConnectionString);
        await c.OpenAsync();
        await using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        await cmd.ExecuteNonQueryAsync();
    }

    public async Task DisposeAsync()
    {
        if (Provider is not null) await Provider.DisposeAsync();
        if (_database is null) return;
        SqlConnection.ClearAllPools();
        var master = new SqlConnectionStringBuilder(Environment.GetEnvironmentVariable(TenantIsolationSqlServerFixture.EnvVar)) { InitialCatalog = "master" }.ConnectionString;
        await using var c = new SqlConnection(master);
        await c.OpenAsync();
        await using var cmd = c.CreateCommand();
        cmd.CommandText = $"IF DB_ID('{_database}') IS NOT NULL BEGIN ALTER DATABASE [{_database}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [{_database}]; END";
        await cmd.ExecuteNonQueryAsync();
    }
}

[CollectionDefinition(Name)]
public sealed class EmailUsageSqlCollection : ICollectionFixture<EmailUsageSqlFixture>
{
    public const string Name = "Correos enviados con SQL Server real";
}

[Collection(EmailUsageSqlCollection.Name)]
public sealed class EmailUsageSqlTests(EmailUsageSqlFixture fx)
{
    private static int _seq;

    /// <summary>Limpia lo de este módulo (la base es desechable; los totales y los límites son de toda la plataforma) y crea dos compañías y un administrador de plataforma.</summary>
    private async Task<(int A, int B, int Admin, Guid PublicB)> FreshAsync()
    {
        fx.Mail.Clear();
        await fx.ExecAsync("DELETE dbo.EmailUsageAlert; DELETE dbo.EmailUsageLimit; DELETE dbo.EmailUsageDay; DELETE dbo.UserNotification WHERE EventCode = 'PLATFORM_EMAIL_USAGE'; UPDATE dbo.BrevoAccountSetting SET ApiKeyVariable = NULL;");
        var n = Interlocked.Increment(ref _seq);
        var a = Convert.ToInt32(await fx.ScalarAsync($"INSERT dbo.Tenant (Name, DefaultLangCode) OUTPUT INSERTED.TenantId VALUES (N'Correo A {n}', N'es')"));
        var b = Convert.ToInt32(await fx.ScalarAsync($"INSERT dbo.Tenant (Name, DefaultLangCode) OUTPUT INSERTED.TenantId VALUES (N'Correo B {n}', N'en')"));
        await fx.ExecAsync("UPDATE dbo.AspNetUsers SET IsActive = 0 WHERE IsPlatformAdmin = 1");   // solo el de esta prueba
        var admin = Convert.ToInt32(await fx.ScalarAsync($"""
            INSERT dbo.AspNetUsers (UserName, NormalizedUserName, Email, NormalizedEmail, EmailConfirmed, PasswordHash, SecurityStamp, ConcurrencyStamp, PhoneNumberConfirmed,
                TwoFactorEnabled, LockoutEnabled, AccessFailedCount, FullName, DefaultTenantId, IsActive, CreatedAtUtc, IsPlatformAdmin, OnboardingRequired, MustChangePassword, LockoutLevel, PreferredLang)
            OUTPUT INSERTED.Id
            VALUES (N'pa{n}', N'PA{n}', N'plataforma{n}@pruebas.invalid', N'PLATAFORMA{n}@PRUEBAS.INVALID', 1, N'x', N'x', N'x', 0, 0, 0, 0, N'Plataforma {n}', {a}, 1, SYSUTCDATETIME(), 1, 0, 0, 0, N'es')
            """));
        var publicB = (Guid)(await fx.ScalarAsync($"SELECT PublicId FROM dbo.Tenant WHERE TenantId = {b}"))!;
        return (a, b, admin, publicB);
    }

    private async Task SendAsync(int? tenantId, int recipients = 1, string subject = "Aviso")
    {
        var (scope, _) = fx.Scope(tenantId);
        await using (scope)
        {
            var email = scope.ServiceProvider.GetRequiredService<ITransactionalEmailSender>();
            var to = Enumerable.Range(1, recipients).Select(i => $"cliente{i}@pruebas.invalid").ToList();
            await email.SendAsync(new EmailMessage(to[0], null, subject, "<p>x</p>", null, null, recipients > 1 ? to : null), CancellationToken.None);
        }
    }

    private async Task<T> AsAdmin<T>(int tenantId, int admin, Func<IServiceProvider, Task<T>> f)
    {
        var (scope, _) = fx.Scope(tenantId, admin, platformAdmin: true);
        await using (scope) return await f(scope.ServiceProvider);
    }

    private List<EmailMessage> AlertMails() => fx.Mail.Sent.Where(m => m.ToEmail.StartsWith("plataforma", StringComparison.Ordinal)).ToList();

    [SqlServerFact]
    public async Task The_section_runs_twice_without_errors_and_leaves_one_of_each()
    {
        var all = await File.ReadAllTextAsync(DatabaseInitializer.UpdateScript(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño")).Path);
        var start = all.IndexOf("2026-12-17 — Correos enviados", StringComparison.Ordinal);
        Assert.True(start > 0);
        var section = all[all.LastIndexOf("/* ----", start, StringComparison.Ordinal)..];
        var end = section.IndexOf("\n/* ----", 10, StringComparison.Ordinal);
        if (end > 0) section = section[..end];
        foreach (var round in new[] { 1, 2 })
            foreach (var batch in System.Text.RegularExpressions.Regex.Split(section, @"^\s*GO\s*$", System.Text.RegularExpressions.RegexOptions.Multiline).Where(b => b.Trim().Length > 0))
                await fx.ExecAsync(batch);
        foreach (var table in new[] { "EmailUsageDay", "EmailUsageLimit", "EmailUsageAlert", "BrevoAccountSetting" })
            Assert.Equal(1, await fx.CountAsync($"SELECT COUNT(*) FROM sys.tables WHERE name = '{table}'"));
        Assert.Equal(1, await fx.CountAsync("SELECT COUNT(*) FROM dbo.LookupCode WHERE Entity = 'EntityType' AND InternalCode = 'BREVO_ACCOUNT_SETTING'"));
        Assert.Equal(1, await fx.CountAsync("SELECT COUNT(*) FROM sys.indexes WHERE name = 'UX_EmailUsageAlert_Once'"));
        // los CHECK de la base: un nombre de variable ajeno no entra ni por SQL
        await Assert.ThrowsAsync<SqlException>(() => fx.ExecAsync("INSERT dbo.BrevoAccountSetting (TenantId, ApiKeyVariable) VALUES (NULL, 'ConnectionStrings__Default')"));
        await Assert.ThrowsAsync<SqlException>(() => fx.ExecAsync("INSERT dbo.EmailUsageLimit (Name, Scope, Period, Cap) VALUES (N'x', 'TENANT', 'DAY', 5)"));
    }

    [SqlServerFact]
    public async Task Crossing_80_and_100_rings_the_bell_and_emails_the_platform_admin_once_per_threshold()
    {
        var (a, b, admin, _) = await FreshAsync();
        var limit = await AsAdmin(a, admin, sp => sp.GetRequiredService<EmailUsageService>()
            .CreateLimitAsync(new EmailUsageLimitRequest("Brevo diario", "PLATFORM", null, null, "DAY", 10), default));
        Assert.Equal((0L, 0m), (limit.Consumed, limit.Percent));

        for (var i = 0; i < 4; i++) await SendAsync(a);
        await SendAsync(b, recipients: 3);   // un correo de grupo a 3 = 3 destinatarios → 7
        Assert.Equal(0, await fx.CountAsync("SELECT COUNT(*) FROM dbo.EmailUsageAlert"));
        Assert.Empty(AlertMails());

        await SendAsync(null);                // 8 → 80 %
        Assert.Equal(1, await fx.CountAsync("SELECT COUNT(*) FROM dbo.EmailUsageAlert WHERE Threshold = 80 AND EmailStatus = 'SENT' AND BellCount = 1 AND EmailsSent = 1"));
        var warn = Assert.Single(AlertMails());
        Assert.Equal($"Correos: «Brevo diario» llegó al 80 % (toda la plataforma)", warn.Subject);
        Assert.Contains("lleva 8 de 10 destinatarios (80 %)", warn.HtmlContent);
        Assert.Contains("enviaron: Correo A", warn.HtmlContent);   // el HTML codifica las tildes; la compañía que más mandó va primero
        // la campana se guarda en la compañía predeterminada del administrador
        Assert.Equal(1, await fx.CountAsync($"SELECT COUNT(*) FROM dbo.UserNotification WHERE UserId = {admin} AND TenantId = {a} AND EventCode = 'PLATFORM_EMAIL_USAGE' AND LinkUrl = '/platform/email-usage'"));
        // el correo del aviso se cuenta (USAGE_ALERT) pero no dispara otro aviso: 9 de 10
        Assert.Equal(9, await fx.CountAsync("SELECT SUM(Recipients) FROM dbo.EmailUsageDay WHERE Channel = 'PROVIDER'"));
        Assert.Equal(1, await fx.CountAsync("SELECT SUM(Recipients) FROM dbo.EmailUsageDay WHERE Kind = 'USAGE_ALERT'"));

        await SendAsync(a);                   // 10 → 100 %
        Assert.Equal(2, AlertMails().Count);
        Assert.Contains("llegó al 100 %", AlertMails()[1].Subject);
        for (var i = 0; i < 3; i++) await SendAsync(a);   // ya avisado: no se repite en el período
        Assert.Equal(2, AlertMails().Count);
        Assert.Equal(2, await fx.CountAsync("SELECT COUNT(*) FROM dbo.EmailUsageAlert"));
        Assert.Equal(2, await fx.CountAsync($"SELECT COUNT(*) FROM dbo.UserNotification WHERE UserId = {admin} AND EventCode = 'PLATFORM_EMAIL_USAGE'"));

        var list = await AsAdmin(a, admin, sp => sp.GetRequiredService<EmailUsageService>().LimitsAsync(default));
        var l = Assert.Single(list);
        Assert.Equal(14, l.Consumed);   // 12 de negocio + 2 avisos
        Assert.Equal(140m, l.Percent);
        Assert.NotNull(l.Alerted80AtUtc);
        Assert.NotNull(l.Alerted100AtUtc);
        Assert.Equal(DateOnly.FromDateTime(DateTime.UtcNow).AddDays(1), l.ResetsOn);

        // la campana de plataforma se ve desde OTRA compañía y se marca leída
        var inbox = await AsAdmin(b, admin, sp => sp.GetRequiredService<NotificationInboxService>().ListAsync(false, 0, 20, default));
        Assert.Equal(2, inbox.Items.Count(n => n.EventCode == EmailUsageRules.BellEventCode));
        Assert.Equal(2, (await AsAdmin(b, admin, sp => sp.GetRequiredService<NotificationInboxService>().UnreadCountAsync(default))).Count);
        Assert.Equal(2, (await AsAdmin(b, admin, sp => sp.GetRequiredService<NotificationInboxService>().MarkAllReadAsync(default))).Marked);

        var alerts = await AsAdmin(a, admin, sp => sp.GetRequiredService<EmailUsageService>().AlertsAsync(50, default));
        Assert.Equal(new[] { 100, 80 }, alerts.Select(x => x.Threshold));
    }

    [SqlServerFact]
    public async Task A_company_limit_counts_only_that_company_and_names_it()
    {
        var (a, b, admin, publicB) = await FreshAsync();
        await AsAdmin(a, admin, sp => sp.GetRequiredService<EmailUsageService>()
            .CreateLimitAsync(new EmailUsageLimitRequest("Solo B", "TENANT", publicB, null, "MONTH", 5), default));
        for (var i = 0; i < 6; i++) await SendAsync(a);   // otra compañía: no cuenta
        Assert.Empty(AlertMails());
        await SendAsync(b, recipients: 4);                   // 4 de 5 → 80 %
        var mail = Assert.Single(AlertMails());
        var bName = (string)(await fx.ScalarAsync($"SELECT Name FROM dbo.Tenant WHERE TenantId = {b}"))!;
        Assert.Equal($"Correos: «Solo B» llegó al 80 % ({bName})", mail.Subject);
        var l = Assert.Single(await AsAdmin(a, admin, sp => sp.GetRequiredService<EmailUsageService>().LimitsAsync(default)));
        Assert.Equal((4L, bName, publicB), (l.Consumed, l.TenantName, l.TenantPublicId));
    }

    [SqlServerFact]
    public async Task Lowering_the_cap_alerts_right_away_and_raising_it_does_not_repeat()
    {
        var (a, _, admin, _) = await FreshAsync();
        var svc = (Func<IServiceProvider, EmailUsageService>)(sp => sp.GetRequiredService<EmailUsageService>());
        var limit = await AsAdmin(a, admin, sp => svc(sp).CreateLimitAsync(new EmailUsageLimitRequest("Semanal", "PLATFORM", null, null, "WEEK", 100), default));
        for (var i = 0; i < 5; i++) await SendAsync(a);
        Assert.Empty(AlertMails());
        // bajar el tope a 6: 5 de 6 = 83 % → avisa al guardar, sin esperar otro correo
        await AsAdmin(a, admin, sp => svc(sp).UpdateLimitAsync(limit.PublicId, new EmailUsageLimitRequest("Semanal", "PLATFORM", null, null, "WEEK", 6), default));
        Assert.Contains("llegó al 80 %", Assert.Single(AlertMails()).Subject);
        // subirlo y bajarlo otra vez dentro del período: el 80 % no se repite
        await AsAdmin(a, admin, sp => svc(sp).UpdateLimitAsync(limit.PublicId, new EmailUsageLimitRequest("Semanal", "PLATFORM", null, null, "WEEK", 1000), default));
        await AsAdmin(a, admin, sp => svc(sp).UpdateLimitAsync(limit.PublicId, new EmailUsageLimitRequest("Semanal", "PLATFORM", null, null, "WEEK", 7), default));
        Assert.Single(AlertMails());
        // apagado no avisa; encendido sí (6 + el aviso = 7 de 7 → 100 %)
        await AsAdmin(a, admin, sp => svc(sp).SetActiveAsync(limit.PublicId, false, default));
        await SendAsync(a);
        Assert.Single(AlertMails());
        await AsAdmin(a, admin, sp => svc(sp).SetActiveAsync(limit.PublicId, true, default));
        Assert.Equal(2, AlertMails().Count);

        // eliminar: deja de verse, el historial queda; el nombre se puede volver a usar
        await AsAdmin(a, admin, async sp => { await svc(sp).DeleteLimitAsync(limit.PublicId, default); return 0; });
        Assert.Empty(await AsAdmin(a, admin, sp => svc(sp).LimitsAsync(default)));
        Assert.Equal(2, (await AsAdmin(a, admin, sp => svc(sp).AlertsAsync(10, default))).Count);
        Assert.Equal(1, await fx.CountAsync("SELECT COUNT(*) FROM dbo.EmailUsageLimit WHERE DeletedAtUtc IS NOT NULL"));
        await AsAdmin(a, admin, sp => svc(sp).CreateLimitAsync(new EmailUsageLimitRequest("Semanal", "PLATFORM", null, null, "WEEK", 1000), default));
        var dup = await Assert.ThrowsAsync<ConflictException>(() => AsAdmin(a, admin, sp => svc(sp).CreateLimitAsync(new EmailUsageLimitRequest(" Semanal ", "PLATFORM", null, null, "DAY", 9), default)));
        Assert.Equal(EmailUsageRules.NameTakenMessage, dup.Message);
        var nf = await Assert.ThrowsAsync<NotFoundException>(() => AsAdmin(a, admin, sp => svc(sp).CreateLimitAsync(new EmailUsageLimitRequest("X", "TENANT", Guid.NewGuid(), null, "DAY", 9), default)));
        Assert.Equal(404, nf.StatusCode);
    }

    [SqlServerFact]
    public async Task The_usage_report_groups_by_day_and_month_and_filters_by_company()
    {
        var (a, b, admin, publicB) = await FreshAsync();
        await SendAsync(a, recipients: 2);
        await SendAsync(b);
        await SendAsync(null);
        var svc = (Func<IServiceProvider, EmailUsageService>)(sp => sp.GetRequiredService<EmailUsageService>());
        var day = await AsAdmin(a, admin, sp => svc(sp).UsageAsync(null, null, "DAY", null, null, null, default));
        Assert.Equal((4L, 3L), (day.Totals.Recipients, day.Totals.Messages));
        Assert.All(day.Rows, r => Assert.Equal(DateTime.UtcNow.ToString("yyyy-MM-dd"), r.Period));
        var month = await AsAdmin(a, admin, sp => svc(sp).UsageAsync(null, null, "month", publicB.ToString(), null, null, default));
        var row = Assert.Single(month.Rows);
        Assert.Equal((DateTime.UtcNow.ToString("yyyy-MM"), publicB, 1), (row.Period, row.TenantPublicId!.Value, row.Recipients));
        var none = await AsAdmin(a, admin, sp => svc(sp).UsageAsync(null, null, null, "none", null, null, default));
        Assert.Equal((1L, (Guid?)null), (none.Totals.Recipients, Assert.Single(none.Rows).TenantPublicId));
        var bad = await Assert.ThrowsAsync<ValidationException>(() => AsAdmin(a, admin, sp => svc(sp).UsageAsync(new DateOnly(2026, 12, 2), new DateOnly(2026, 12, 1), null, null, null, null, default)));
        Assert.Equal(EmailUsageRules.RangeInvertedMessage, bad.Message);
    }

    [SqlServerFact]
    public async Task The_counter_never_saves_the_pending_changes_of_the_caller()
    {
        var (a, _, _, _) = await FreshAsync();
        var (scope, _) = fx.Scope(a);
        await using (scope)
        {
            var db = scope.ServiceProvider.GetRequiredService<TeikemDbContext>();
            db.Tenants.Add(new Teikem.Domain.Tenancy.Tenant { Name = "No se guarda " + Guid.NewGuid().ToString("N")[..6] });
            await scope.ServiceProvider.GetRequiredService<ITransactionalEmailSender>().SendAsync(new EmailMessage("x@pruebas.invalid", null, "s", "<p/>"), default);
            Assert.Equal(EntityState.Added, db.ChangeTracker.Entries<Teikem.Domain.Tenancy.Tenant>().Single().State);
        }
        Assert.Equal(0, await fx.CountAsync("SELECT COUNT(*) FROM dbo.Tenant WHERE Name LIKE N'No se guarda %'"));
        Assert.Equal(1, await fx.CountAsync("SELECT SUM(Recipients) FROM dbo.EmailUsageDay"));
    }

    [SqlServerFact]
    public async Task The_brevo_account_keeps_only_variable_names_validates_them_audits_and_applies_at_once()
    {
        var (a, b, admin, publicB) = await FreshAsync();
        var acc = (Func<IServiceProvider, BrevoAccountService>)(sp => sp.GetRequiredService<BrevoAccountService>());
        foreach (var bad in new[] { "ConnectionStrings__Default", "PATH", "Brevo__../x", "Brevo__", "brevo__x" })
        {
            var ex = await Assert.ThrowsAsync<ValidationException>(() => AsAdmin(a, admin, sp => acc(sp).SetGlobalAsync(new BrevoAccountVariableRequest(bad), default)));
            Assert.Equal(BrevoAccountRules.VariableInvalidMessage, ex.Message);
        }
        var r = await AsAdmin(a, admin, sp => acc(sp).SetGlobalAsync(new BrevoAccountVariableRequest(" Brevo__ApiKey_Global "), default));
        Assert.Equal("Brevo__ApiKey_Global", r.GlobalVariable);
        r = await AsAdmin(a, admin, sp => acc(sp).SetTenantAsync(publicB, new BrevoAccountVariableRequest("Brevo__ApiKey_CompaniaB"), default));
        Assert.Equal("Brevo__ApiKey_CompaniaB", r.Tenants.Single(t => t.TenantPublicId == publicB).EffectiveAccount);
        Assert.Contains(r.Tenants, t => t.Variable is null && t.EffectiveAccount == "Brevo__ApiKey_Global");

        // el directorio lo ve al instante (sin esperar la caché)
        var dir = fx.Provider!.GetRequiredService<IBrevoAccountDirectory>();
        Assert.Equal("Brevo__ApiKey_CompaniaB", await dir.VariableForAsync(b, default));
        Assert.Equal("Brevo__ApiKey_Global", await dir.VariableForAsync(a, default));
        Assert.Equal("Brevo__ApiKey_Global", await dir.VariableForAsync(null, default));

        // la bitácora guarda el nombre (de la compañía B en su compañía); quitar deja la fila sin nombre (nunca DELETE)
        Assert.True(await fx.CountAsync($"""
            SELECT COUNT(*) FROM dbo.AuditLog l JOIN dbo.LookupCode e ON e.LookupCodeId = l.EntityTypeLookupId
            WHERE e.InternalCode = 'BREVO_ACCOUNT_SETTING' AND l.TenantId = {b}
            """) >= 1);
        r = await AsAdmin(a, admin, sp => acc(sp).RemoveTenantAsync(publicB, default));
        Assert.Equal("Brevo__ApiKey_Global", r.Tenants.Single(t => t.TenantPublicId == publicB).EffectiveAccount);
        Assert.Equal(1, await fx.CountAsync($"SELECT COUNT(*) FROM dbo.BrevoAccountSetting WHERE TenantId = {b} AND ApiKeyVariable IS NULL"));
        r = await AsAdmin(a, admin, sp => acc(sp).SetGlobalAsync(new BrevoAccountVariableRequest(""), default));
        Assert.Null(r.GlobalVariable);
        Assert.Null(await dir.VariableForAsync(a, default));
        await Assert.ThrowsAsync<NotFoundException>(() => AsAdmin(a, admin, sp => acc(sp).SetTenantAsync(Guid.NewGuid(), new BrevoAccountVariableRequest("Brevo__X"), default)));
    }

    [SqlServerFact]
    public async Task A_brevo_account_limit_counts_only_what_left_through_that_account()
    {
        var (a, b, admin, _) = await FreshAsync();
        // el correo falso no es Brevo: su cuenta es «Brevo:ApiKey»; otra cuenta no suma
        await AsAdmin(a, admin, sp => sp.GetRequiredService<EmailUsageService>()
            .CreateLimitAsync(new EmailUsageLimitRequest("Cuenta 2", "BREVO_ACCOUNT", null, "Brevo__ApiKey_Compania2", "DAY", 2), default));
        await AsAdmin(a, admin, sp => sp.GetRequiredService<EmailUsageService>()
            .CreateLimitAsync(new EmailUsageLimitRequest("Cuenta general", "BREVO_ACCOUNT", null, BrevoAccountRules.ConfigAccountKey, "DAY", 5), default));
        for (var i = 0; i < 4; i++) await SendAsync(i % 2 == 0 ? a : b);
        var mail = Assert.Single(AlertMails());
        Assert.Equal("Correos: «Cuenta general» llegó al 80 % (cuenta de Brevo Brevo:ApiKey)", mail.Subject);
        var limits = await AsAdmin(a, admin, sp => sp.GetRequiredService<EmailUsageService>().LimitsAsync(default));
        Assert.Equal(0L, limits.Single(l => l.Name == "Cuenta 2").Consumed);
    }
}
