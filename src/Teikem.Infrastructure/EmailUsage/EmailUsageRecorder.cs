using System.Data;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Teikem.Domain.Platform;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Persistence;

namespace Teikem.Infrastructure.EmailUsage;

/// <summary>
/// 2026-12-17 — anota cada envío en dbo.EmailUsageDay (un MERGE atómico por día, compañía, cuenta, tipo y canal) en un scope PROPIO: nunca guarda los cambios
/// pendientes del servicio que mandó el correo ni entra en su transacción. Después, si el correo salió por el proveedor real y no es un aviso de este módulo,
/// revisa los límites (<see cref="EmailUsageAlertService"/>), que es barato: unas pocas consultas sobre los totales del período.
/// </summary>
public sealed class EmailUsageRecorder(IServiceScopeFactory scopes, ILogger<EmailUsageRecorder> logger) : IEmailUsageRecorder
{
    public const string MergeSql = """
        MERGE dbo.EmailUsageDay WITH (HOLDLOCK) AS t
        USING (SELECT @d AS UsageDate, @tid AS SenderTenantId, @acct AS AccountKey, @kind AS Kind, @ch AS Channel) AS s
        ON t.UsageDate = s.UsageDate AND (t.SenderTenantId = s.SenderTenantId OR (t.SenderTenantId IS NULL AND s.SenderTenantId IS NULL))
           AND t.AccountKey = s.AccountKey AND t.Kind = s.Kind AND t.Channel = s.Channel
        WHEN MATCHED THEN UPDATE SET Recipients = t.Recipients + @rec, Messages = t.Messages + @msg,
            FailedRecipients = t.FailedRecipients + @frec, FailedMessages = t.FailedMessages + @fmsg, UpdatedAtUtc = SYSUTCDATETIME()
        WHEN NOT MATCHED THEN INSERT (UsageDate, SenderTenantId, AccountKey, Kind, Channel, Recipients, Messages, FailedRecipients, FailedMessages, UpdatedAtUtc)
            VALUES (s.UsageDate, s.SenderTenantId, s.AccountKey, s.Kind, s.Channel, @rec, @msg, @frec, @fmsg, SYSUTCDATETIME());
        """;

    public async Task RecordAsync(EmailUsageEntry e, CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<TeikemDbContext>();
        var n = Math.Max(0, e.Recipients);
        var parameters = new object[]
        {
            new SqlParameter("@d", SqlDbType.Date) { Value = DateOnly.FromDateTime(e.AtUtc).ToDateTime(TimeOnly.MinValue) },
            new SqlParameter("@tid", SqlDbType.Int) { Value = (object?)e.SenderTenantId ?? DBNull.Value },
            new SqlParameter("@acct", SqlDbType.VarChar, 80) { Value = Cut(e.AccountKey, 80) },
            new SqlParameter("@kind", SqlDbType.VarChar, 30) { Value = Cut(e.Kind, 30) },
            new SqlParameter("@ch", SqlDbType.VarChar, 10) { Value = e.Channel },
            new SqlParameter("@rec", SqlDbType.Int) { Value = e.Succeeded ? n : 0 },
            new SqlParameter("@msg", SqlDbType.Int) { Value = e.Succeeded ? 1 : 0 },
            new SqlParameter("@frec", SqlDbType.Int) { Value = e.Succeeded ? 0 : n },
            new SqlParameter("@fmsg", SqlDbType.Int) { Value = e.Succeeded ? 0 : 1 },
        };
        await db.Database.ExecuteSqlRawAsync(MergeSql, parameters, ct);

        if (!e.Succeeded || e.SuppressAlerts || e.Channel != EmailUsageChannels.Provider) return;
        try
        {
            // el correo del aviso se cuenta, pero nunca vuelve a revisar los límites (SuppressAlerts): así no hay bucle
            using (EmailSendContext.Use(kind: EmailUsageKinds.UsageAlert, suppressAlerts: true))
                await scope.ServiceProvider.GetRequiredService<EmailUsageAlertService>().EvaluateAsync(DateTime.UtcNow, null, ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogError(ex, "No se pudieron revisar los límites de correo después de un envío.");
        }
    }

    private static string Cut(string? s, int max) => string.IsNullOrEmpty(s) ? string.Empty : s.Length <= max ? s : s[..max];
}
