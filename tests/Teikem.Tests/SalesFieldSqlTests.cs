using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Clients;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Jobs;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Xunit;
using R = Teikem.Domain.Sales.SalesFieldRules;

namespace Teikem.Tests;

/// <summary>
/// Lote 256 — la ruta del vendedor en campo contra SQL Server REAL armado con los tres scripts de producción (estructura, seed y update, con sus FK, CHECK e índices
/// únicos filtrados) y el DI real (<see cref="RealOrdersFixture"/>; se omite sin TEIKEM_TEST_SQLSERVER). Se prueba la sección del lote (otra corrida no cambia nada y
/// propaga sales.fieldtrack a los roles clonados que capturan ventas o administran el análisis), abrir y cerrar la jornada (la anterior se cierra sola), los lotes de
/// puntos (inválidos, repetidos, tardíos), las visitas (MANUAL actualiza la ubicación del cliente y guarda la anterior; SUGGESTED no), /nearby, la jornada ajena y
/// de otra compañía (404), la retención de 60 días y el informe (jornadas, detalle y cobertura) con datos sembrados por el servicio.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class SalesFieldSqlTests(RealOrdersFixture fx)
{
    private const string Marker = "Lote 256: Ruta del vendedor en campo";

    // ---------------------------------------------------------------- ayudantes

    private static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección del Lote 256 en logistica-db-update.sql.");
        return SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal));
    }

    private static List<string> Batches(string section)
        => Regex.Split(section, @"^\s*GO\s*$", RegexOptions.Multiline).Select(b => b.Trim())
            .Where(b => Regex.Replace(b, @"/\*.*?\*/", string.Empty, RegexOptions.Singleline).Trim().Length > 0).ToList();

    private static string Lit(DateTime d) => d.ToString("yyyy-MM-dd'T'HH:mm:ss.fffffff", CultureInfo.InvariantCulture);

    private static async Task<T> Field<T>(RealWorld w, Func<SalesFieldService, Task<T>> f, int? user = null)
    {
        await using var s = w.Scope(user);
        return await f(s.Get<SalesFieldService>());
    }

    private static async Task<T> Report<T>(RealWorld w, Func<SalesFieldReportService, Task<T>> f)
    {
        await using var s = w.Scope();
        return await f(s.Get<SalesFieldReportService>());
    }

    private static Task<SalesFieldSessionDto> StartAsync(RealWorld w, string mode = SalesFieldCodes.ModeTrack, int? user = null, decimal? lat = null, decimal? lng = null)
        => Field(w, f => f.StartAsync(new SalesFieldStartRequest(mode, lat, lng), default), user);

    /// <summary>Corre la jornada hacia atrás (para mandar puntos y visitas con horas del pasado).</summary>
    private static Task BackdateAsync(RealWorld w, Guid session, DateTime startedAtUtc, DateTime? endedAtUtc = null)
        => w.ExecAsync($"UPDATE dbo.SalesFieldSession SET StartedAtUtc = '{Lit(startedAtUtc)}'"
                       + (endedAtUtc is DateTime e ? $", EndedAtUtc = '{Lit(e)}'" : string.Empty) + $" WHERE PublicId = '{session}'");

    private static async Task<(int Id, Guid PublicId)> ClientAsync(RealWorld w, string code, string name, decimal? lat = null, decimal? lng = null, int? repId = null, bool active = true)
    {
        await using var s = w.Scope();
        var status = await s.Db.StatusCodes.AsNoTracking().Where(x => x.Entity == StatusDomains.ClientStatus && x.InternalCode == ClientStatuses.Active)
            .Select(x => x.StatusCodeId).SingleAsync();
        var c = new Client
        {
            PublicId = Guid.NewGuid(), TenantId = w.TenantId, Code = code, Name = name, StatusCodeId = status, IsActive = active, CreatedAtUtc = DateTime.UtcNow,
            GeoLatitude = lat, GeoLongitude = lng, SalesRepId = repId,
        };
        s.Db.Clients.Add(c);
        await s.Db.SaveChangesAsync();
        return (c.ClientId, c.PublicId);
    }

    private static SalesFieldPointDto Pt(DateTime at, decimal lat, decimal lng) => new(at, lat, lng, 5m, 1.2m);

    // ---------------------------------------------------------------- la sección y el permiso

    [SqlServerFact]
    public async Task The_section_runs_again_without_changes_and_propagates_the_permission_to_cloned_roles()
    {
        var w = await fx.NewWorldAsync("Ruta sección", products: 1);
        // roles YA clonados de la compañía (como si la sección corriera sobre una base en producción)
        var t = w.TenantId;
        await w.ExecAsync($"""
            INSERT dbo.Role (TenantId, Name, IsSystem, IsActive) VALUES
                ({t}, N'Sales', 0, 1), ({t}, N'Vendedores de ruta', 0, 1), ({t}, N'Gerente de ventas', 0, 1), ({t}, N'Bodega', 0, 1), ({t}, N'TenantAdmin', 0, 1), ({t}, N'Viejo', 0, 0);
            INSERT dbo.RolePermission (RoleId, PermissionId)
            SELECT r.RoleId, p.PermissionId FROM dbo.Role r JOIN dbo.Permission p ON p.Code = CASE r.Name
                WHEN N'Sales' THEN 'sales.create' WHEN N'Vendedores de ruta' THEN 'sales.create' WHEN N'Gerente de ventas' THEN 'sales.analysis.manage'
                WHEN N'Bodega' THEN 'inventory.view' WHEN N'Viejo' THEN 'sales.create' END
            WHERE r.TenantId = {t} AND r.Name <> N'TenantAdmin';
            DELETE dbo.AppliedMigration WHERE Code = 'L256_SALES_FIELDTRACK_PERMS';
            """);
        var before = await w.ScalarAsync<int>("SELECT (SELECT COUNT(*) FROM dbo.LookupCode) + (SELECT COUNT(*) FROM dbo.Permission)");

        await using (var c = new SqlConnection(w.ConnectionString))
        {
            await c.OpenAsync();
            foreach (var _ in new[] { 1, 2 })
                foreach (var batch in Batches(Section()))
                {
                    await using var cmd = c.CreateCommand();
                    cmd.CommandText = batch;
                    await cmd.ExecuteNonQueryAsync();
                }
        }

        Assert.Equal(before, await w.ScalarAsync<int>("SELECT (SELECT COUNT(*) FROM dbo.LookupCode) + (SELECT COUNT(*) FROM dbo.Permission)"));
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.Permission WHERE Code = '{PermissionCatalog.SalesFieldTrack}'"));
        Assert.Equal(1, await w.ScalarAsync<int>("SELECT COUNT(*) FROM dbo.AppliedMigration WHERE Code = 'L256_SALES_FIELDTRACK_PERMS'"));
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.LookupCode WHERE Entity = N'EntityType' AND InternalCode = N'{SalesFieldCodes.EntityType}'"));
        Assert.Equal(1, await w.ScalarAsync<int>("SELECT COUNT(*) FROM sys.indexes WHERE name = 'UX_SalesFieldSession_Open' AND is_unique = 1 AND has_filter = 1"));
        Assert.Equal(5, await w.ScalarAsync<int>("SELECT COUNT(*) FROM sys.columns WHERE object_id = OBJECT_ID('dbo.Client') AND name LIKE 'Geo%' AND name <> 'GeoPoint'"));

        var withPerm = new List<string>();
        await using (var c = new SqlConnection(w.ConnectionString))
        {
            await c.OpenAsync();
            await using var cmd = c.CreateCommand();
            cmd.CommandText = $"""
                SELECT r.Name FROM dbo.RolePermission rp JOIN dbo.Role r ON r.RoleId = rp.RoleId JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId
                WHERE p.Code = '{PermissionCatalog.SalesFieldTrack}' AND r.TenantId = {t}
                """;
            await using var rd = await cmd.ExecuteReaderAsync();
            while (await rd.ReadAsync()) withPerm.Add(rd.GetString(0));
        }
        Assert.Equal(new[] { "Gerente de ventas", "Sales", "TenantAdmin", "Vendedores de ruta" }, withPerm.OrderBy(x => x, StringComparer.Ordinal).ToArray());

        // las plantillas (las pone el sembrador de permisos al arrancar)
        foreach (var role in new[] { "TenantAdmin", "Sales", "SalesSupervisor", "SalesOffice" })
            Assert.Equal(1, await w.ScalarAsync<int>($"""
                SELECT COUNT(*) FROM dbo.RolePermission rp JOIN dbo.Role r ON r.RoleId = rp.RoleId JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId
                WHERE r.TenantId IS NULL AND r.Name = N'{role}' AND p.Code = '{PermissionCatalog.SalesFieldTrack}'
                """));
    }

    [SqlServerFact]
    public async Task The_database_keeps_one_open_session_per_user_and_the_checks()
    {
        var w = await fx.NewWorldAsync("Ruta CHECK", products: 1);
        await StartAsync(w);
        var err = await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync(
            $"INSERT dbo.SalesFieldSession (TenantId, UserId, Mode, StartedAtUtc) VALUES ({w.TenantId}, {w.UserId}, N'TRACK', SYSUTCDATETIME())"));
        Assert.Equal(2601, err.Number);   // UX_SalesFieldSession_Open
        var mode = await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync(
            $"INSERT dbo.SalesFieldSession (TenantId, UserId, Mode, StartedAtUtc, EndedAtUtc, EndReason) VALUES ({w.TenantId}, {w.UserId}, N'WALK', SYSUTCDATETIME(), SYSUTCDATETIME(), N'USER')"));
        Assert.Equal(547, mode.Number);
        var geo = await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync($"UPDATE dbo.Client SET GeoLatitude = 18 WHERE ClientId = {w.ClientId}"));
        Assert.Equal(547, geo.Number);   // CK_Client_Geo: las dos o ninguna
    }

    // ---------------------------------------------------------------- jornada

    [SqlServerFact]
    public async Task Starting_a_session_closes_the_previous_one_and_end_is_idempotent()
    {
        var w = await fx.NewWorldAsync("Ruta jornada", products: 1);
        var first = await StartAsync(w, SalesFieldCodes.ModeTrack, lat: 18.4655m, lng: -66.1057m);
        Assert.True(first.IsOpen);
        Assert.Equal((18.4655m, -66.1057m), (first.StartLat!.Value, first.StartLng!.Value));
        var cur = await Field(w, f => f.CurrentAsync(default));
        Assert.True(cur.Active);
        Assert.Equal(first.PublicId, cur.Session!.PublicId);

        var second = await StartAsync(w, SalesFieldCodes.ModeCheckin);
        Assert.Equal(SalesFieldCodes.ModeCheckin, second.Mode);
        var list = await Field(w, f => f.ListAsync(20, default));
        Assert.Equal(new[] { second.PublicId, first.PublicId }, list.Select(x => x.PublicId));
        Assert.Equal((SalesFieldCodes.EndAutoClosed, false), (list[1].EndReason, list[1].IsOpen));
        Assert.Equal(1, await w.CountAsync("SalesFieldSession", "EndedAtUtc IS NULL"));

        var ended = await Field(w, f => f.EndAsync(second.PublicId, new SalesFieldEndRequest(18.2m, -66.3m), default));
        Assert.Equal((SalesFieldCodes.EndUser, false, 18.2m), (ended.EndReason, ended.IsOpen, ended.EndLat!.Value));
        var again = await Field(w, f => f.EndAsync(second.PublicId, null, default));
        Assert.Equal(ended.EndedAtUtc, again.EndedAtUtc);
        Assert.False((await Field(w, f => f.CurrentAsync(default))).Active);

        var bad = await Assert.ThrowsAsync<ValidationException>(() => StartAsync(w, "WALK"));
        Assert.Equal(R.ModeInvalidMessage, bad.Message);
        var half = await Assert.ThrowsAsync<ValidationException>(() => StartAsync(w, lat: 18m));
        Assert.Equal(R.CoordinatesRequiredMessage, half.Message);
        var range = await Assert.ThrowsAsync<ValidationException>(() => StartAsync(w, lat: 91m, lng: 0m));
        Assert.Equal(R.CoordinatesInvalidMessage, range.Message);

        // la bitácora de auditoría registra jornadas (SALES_FIELD)
        Assert.True(await w.ScalarAsync<int>($"""
            SELECT COUNT(*) FROM dbo.AuditLog a JOIN dbo.LookupCode l ON l.LookupCodeId = a.EntityTypeLookupId
            WHERE a.TenantId = {w.TenantId} AND l.Entity = N'EntityType' AND l.InternalCode = N'{SalesFieldCodes.EntityType}'
            """) >= 2);
    }

    // ---------------------------------------------------------------- puntos

    [SqlServerFact]
    public async Task Pings_discard_invalid_and_repeated_points_and_accept_late_batches_up_to_24_hours()
    {
        var w = await fx.NewWorldAsync("Ruta puntos", products: 1);
        var s = await StartAsync(w);
        var now = DateTime.UtcNow;
        await BackdateAsync(w, s.PublicId, now.AddHours(-1));
        var batch = new SalesFieldPingsRequest(new[]
        {
            Pt(now.AddMinutes(-50), 18.40m, -66.10m), Pt(now.AddMinutes(-40), 18.41m, -66.10m), Pt(now.AddMinutes(-30), 18.42m, -66.10m),
            Pt(now.AddMinutes(-40), 18.41m, -66.10m),   // repetido en el lote
            Pt(now.AddMinutes(-20), 0m, 0m),            // sin señal
            Pt(now.AddMinutes(-20), 95m, -66.10m),      // fuera de rango
            Pt(now.AddHours(-2), 18.40m, -66.10m),      // antes de la jornada
            Pt(now.AddHours(1), 18.40m, -66.10m),       // futuro
        });
        Assert.Equal(new SalesFieldPingsResultDto(3, 4, 1), await Field(w, f => f.AddPingsAsync(s.PublicId, batch, default)));
        // reenviar el mismo lote (la app sin señal reintenta): nada nuevo
        Assert.Equal(new SalesFieldPingsResultDto(0, 4, 4), await Field(w, f => f.AddPingsAsync(s.PublicId, batch, default)));
        Assert.Equal(3, await w.CountAsync("SalesFieldPing"));
        Assert.Equal(5.0m, await w.ScalarAsync<decimal>("SELECT TOP 1 AccuracyM FROM dbo.SalesFieldPing WHERE TenantId = " + w.TenantId));

        var tooMany = new SalesFieldPingsRequest(Enumerable.Range(0, 201).Select(i => Pt(now.AddSeconds(-i), 18.4m, -66.1m)).ToList());
        var ex = await Assert.ThrowsAsync<ValidationException>(() => Field(w, f => f.AddPingsAsync(s.PublicId, tooMany, default)));
        Assert.Equal(R.TooManyPointsMessage, ex.Message);

        // cerrada: el lote tardío con horas de la jornada entra
        await Field(w, f => f.EndAsync(s.PublicId, null, default));
        var late = new SalesFieldPingsRequest(new[] { Pt(now.AddMinutes(-10), 18.43m, -66.10m) });
        Assert.Equal(1, (await Field(w, f => f.AddPingsAsync(s.PublicId, late, default))).Accepted);
        // cerrada hace más de 24 h: 409
        await BackdateAsync(w, s.PublicId, now.AddHours(-27), now.AddHours(-25));
        var closed = await Assert.ThrowsAsync<ConflictException>(() => Field(w, f => f.AddPingsAsync(s.PublicId, late, default)));
        Assert.Equal(R.SessionClosedTooLongMessage, closed.Message);
        Assert.Equal(4, await w.CountAsync("SalesFieldPing"));
    }

    // ---------------------------------------------------------------- visitas

    [SqlServerFact]
    public async Task A_manual_visit_updates_the_client_location_keeping_the_previous_one_and_a_suggested_one_does_not()
    {
        var w = await fx.NewWorldAsync("Ruta visitas", products: 1);
        var a = await ClientAsync(w, "VA", "Colmado A");
        var b = await ClientAsync(w, "VB", "Colmado B", 18.0001m, -66.0m);
        var s = await StartAsync(w, SalesFieldCodes.ModeCheckin);
        var now = DateTime.UtcNow;
        await BackdateAsync(w, s.PublicId, now.AddHours(-2));

        var v1 = await Field(w, f => f.AddVisitAsync(s.PublicId, new SalesFieldVisitRequest(a.PublicId, 18.2m, -66.3m, 8m, "MANUAL", now.AddMinutes(-90), " Compró "), default));
        Assert.Equal((a.PublicId, (int?)null, true, "Compró"), (v1.ClientPublicId, v1.DistanceToClientM, v1.ClientLocationUpdated, v1.Note));
        Assert.Equal("18.200000|-66.300000|FIELD_VISIT|" + w.UserId,
            await w.ScalarAsync<string>($"SELECT CONCAT(GeoLatitude, '|', GeoLongitude, '|', GeoSource, '|', GeoUpdatedBy) FROM dbo.Client WHERE ClientId = {a.Id}"));
        Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.SalesFieldVisit WHERE PublicId = '{v1.PublicId}' AND PrevClientLat IS NOT NULL"));

        // otra llegada MANUAL al mismo cliente, ≈ 100 m más al norte: mide contra la ubicación que tenía y guarda la anterior
        var v2 = await Field(w, f => f.AddVisitAsync(s.PublicId, new SalesFieldVisitRequest(a.PublicId, 18.2009m, -66.3m, null, null, now.AddMinutes(-60)), default));
        Assert.Equal(SalesFieldCodes.SourceManual, v2.Source);
        Assert.InRange(v2.DistanceToClientM!.Value, 99, 101);
        Assert.Equal("18.200000|-66.300000", await w.ScalarAsync<string>($"SELECT CONCAT(PrevClientLat, '|', PrevClientLng) FROM dbo.SalesFieldVisit WHERE PublicId = '{v2.PublicId}'"));
        Assert.Equal(18.2009m, await w.ScalarAsync<decimal>($"SELECT GeoLatitude FROM dbo.Client WHERE ClientId = {a.Id}"));

        // SUGGESTED: mide la distancia y NO toca la ubicación
        var req = new SalesFieldVisitRequest(b.PublicId, 18.0m, -66.0m, null, "SUGGESTED", now.AddMinutes(-30));
        var v3 = await Field(w, f => f.AddVisitAsync(s.PublicId, req, default));
        Assert.Equal((false, SalesFieldCodes.SourceSuggested), (v3.ClientLocationUpdated, v3.Source));
        Assert.InRange(v3.DistanceToClientM!.Value, 10, 12);
        Assert.Equal("18.000100|-66.000000", await w.ScalarAsync<string>($"SELECT CONCAT(GeoLatitude, '|', GeoLongitude) FROM dbo.Client WHERE ClientId = {b.Id}"));
        // la app reintenta la misma visita: devuelve la que ya existe
        Assert.Equal(v3.PublicId, (await Field(w, f => f.AddVisitAsync(s.PublicId, req, default))).PublicId);
        Assert.Equal(3, await w.CountAsync("SalesFieldVisit"));

        // salida
        var before = await Assert.ThrowsAsync<ValidationException>(() => Field(w, f => f.LeaveAsync(s.PublicId, v1.PublicId, new SalesFieldLeaveRequest(now.AddMinutes(-95)), default)));
        Assert.Equal(R.LeftBeforeArrivedMessage, before.Message);
        var left = await Field(w, f => f.LeaveAsync(s.PublicId, v1.PublicId, new SalesFieldLeaveRequest(now.AddMinutes(-70)), default));
        Assert.Equal(now.AddMinutes(-70), left.LeftAtUtc!.Value);
        Assert.Equal(left.LeftAtUtc, (await Field(w, f => f.LeaveAsync(s.PublicId, v1.PublicId, new SalesFieldLeaveRequest(now.AddMinutes(-70)), default))).LeftAtUtc);
        var twice = await Assert.ThrowsAsync<ConflictException>(() => Field(w, f => f.LeaveAsync(s.PublicId, v1.PublicId, new SalesFieldLeaveRequest(now.AddMinutes(-65)), default)));
        Assert.Equal(R.AlreadyLeftMessage, twice.Message);

        var current = await Field(w, f => f.CurrentAsync(default));
        Assert.Equal(new[] { v1.PublicId, v2.PublicId, v3.PublicId }, current.Session!.Visits.Select(v => v.PublicId));

        // validaciones
        async Task<string> Bad(SalesFieldVisitRequest r) => (await Assert.ThrowsAsync<ValidationException>(() => Field(w, f => f.AddVisitAsync(s.PublicId, r, default)))).Message;
        Assert.Equal(R.ClientRequiredMessage, await Bad(new SalesFieldVisitRequest(null, 18m, -66m)));
        Assert.Equal(R.SourceInvalidMessage, await Bad(new SalesFieldVisitRequest(a.PublicId, 18m, -66m, null, "AUTO")));
        Assert.Equal(R.CoordinatesRequiredMessage, await Bad(new SalesFieldVisitRequest(a.PublicId, null, -66m)));
        Assert.Equal(R.NoteTooLongMessage, await Bad(new SalesFieldVisitRequest(a.PublicId, 18m, -66m, Note: new string('x', 501))));
        Assert.Equal(R.ArrivedInFutureMessage, await Bad(new SalesFieldVisitRequest(a.PublicId, 18m, -66m, ArrivedAtUtc: now.AddHours(1))));
        Assert.Equal(R.ArrivedOutsideSessionMessage, await Bad(new SalesFieldVisitRequest(a.PublicId, 18m, -66m, ArrivedAtUtc: now.AddHours(-5))));
        await Assert.ThrowsAsync<NotFoundException>(() => Field(w, f => f.AddVisitAsync(s.PublicId, new SalesFieldVisitRequest(Guid.NewGuid(), 18m, -66m), default)));

        // cerrada: sin hora de llegada, 409
        await Field(w, f => f.EndAsync(s.PublicId, null, default));
        var closed = await Assert.ThrowsAsync<ConflictException>(() => Field(w, f => f.AddVisitAsync(s.PublicId, new SalesFieldVisitRequest(a.PublicId, 18m, -66m), default)));
        Assert.Equal(R.SessionClosedMessage, closed.Message);
    }

    [SqlServerFact]
    public async Task Nearby_returns_the_active_clients_with_location_within_the_radius()
    {
        var w = await fx.NewWorldAsync("Ruta cercanos", products: 1);
        var other = await fx.NewWorldAsync("Ruta cercanos B", products: 1);
        // ≈ 22 m, ≈ 61 m, ≈ 200 m al norte; uno inactivo a 11 m; uno de otra compañía a 5 m
        var n1 = await ClientAsync(w, "N1", "Cercano 1", 17.9002m, -65.9m);
        var n2 = await ClientAsync(w, "N2", "Cercano 2", 17.90055m, -65.9m);
        await ClientAsync(w, "N3", "Lejos", 17.9018m, -65.9m);
        await ClientAsync(w, "N4", "Inactivo", 17.9001m, -65.9m, active: false);
        await ClientAsync(other, "X1", "Ajeno", 17.90005m, -65.9m);

        var near = await Field(w, f => f.NearbyAsync(17.9m, -65.9m, default));
        Assert.Equal(new[] { n1.PublicId, n2.PublicId }, near.Select(x => x.PublicId));
        Assert.Equal(("N1", "Cercano 1"), (near[0].Code, near[0].Name));
        Assert.InRange(near[0].DistanceM, 21, 23);
        Assert.InRange(near[1].DistanceM, 60, 62);
        var ex = await Assert.ThrowsAsync<ValidationException>(() => Field(w, f => f.NearbyAsync(17.9m, null, default)));
        Assert.Equal(R.CoordinatesRequiredMessage, ex.Message);
        Assert.Single(await Field(other, f => f.NearbyAsync(17.9m, -65.9m, default)));
    }

    // ---------------------------------------------------------------- jornada ajena y otra compañía

    [SqlServerFact]
    public async Task Another_users_session_and_another_companys_session_are_not_found()
    {
        var w = await fx.NewWorldAsync("Ruta ajena", products: 1);
        var b = await fx.NewWorldAsync("Ruta ajena B", products: 1);
        var mine = await StartAsync(w);
        var visit = await Field(w, f => f.AddVisitAsync(mine.PublicId, new SalesFieldVisitRequest(w.ClientPublicId, 18.3m, -66.2m), default));
        var otherUser = await w.AddUserAsync("Otro vendedor");

        // otra persona de la misma compañía: no la ve ni la toca
        Assert.False((await Field(w, f => f.CurrentAsync(default), otherUser)).Active);
        Assert.Empty(await Field(w, f => f.ListAsync(20, default), otherUser));
        var pts = new SalesFieldPingsRequest(new[] { Pt(DateTime.UtcNow, 18.3m, -66.2m) });
        await Assert.ThrowsAsync<NotFoundException>(() => Field(w, f => f.AddPingsAsync(mine.PublicId, pts, default), otherUser));
        await Assert.ThrowsAsync<NotFoundException>(() => Field(w, f => f.AddVisitAsync(mine.PublicId, new SalesFieldVisitRequest(w.ClientPublicId, 18.3m, -66.2m), default), otherUser));
        await Assert.ThrowsAsync<NotFoundException>(() => Field(w, f => f.LeaveAsync(mine.PublicId, visit.PublicId, null, default), otherUser));
        await Assert.ThrowsAsync<NotFoundException>(() => Field(w, f => f.EndAsync(mine.PublicId, null, default), otherUser));
        // abrir la suya no cierra la de otro
        await StartAsync(w, user: otherUser);
        Assert.True((await Field(w, f => f.CurrentAsync(default))).Active);

        // otra compañía (su usuario y su administrador): 404 en la app y en el informe, y su informe no la trae
        var nf = await Assert.ThrowsAsync<NotFoundException>(() => Field(b, f => f.EndAsync(mine.PublicId, null, default)));
        Assert.Equal("Jornada", nf.What);
        await Assert.ThrowsAsync<NotFoundException>(() => Report(b, r => r.SessionAsync(mine.PublicId, default)));
        Assert.DoesNotContain((await Report(b, r => r.DaysAsync(null, null, null, null, default))).Rows, x => x.SessionPublicId == mine.PublicId);
        // ni un cliente de la otra compañía sirve para una visita
        await Assert.ThrowsAsync<NotFoundException>(() => Field(w, f => f.AddVisitAsync(mine.PublicId, new SalesFieldVisitRequest(b.ClientPublicId, 18.3m, -66.2m), default)));
        Assert.True((await Report(w, r => r.DaysAsync(null, null, null, null, default))).Rows.Any(x => x.SessionPublicId == mine.PublicId));
    }

    // ---------------------------------------------------------------- retención

    [SqlServerFact]
    public async Task The_purge_deletes_only_this_companys_points_older_than_60_days()
    {
        var w = await fx.NewWorldAsync("Ruta purga", products: 1);
        var b = await fx.NewWorldAsync("Ruta purga B", products: 1);
        var sa = await StartAsync(w);
        var sb = await StartAsync(b);
        var now = DateTime.UtcNow;
        foreach (var (world, session) in new[] { (w, sa), (b, sb) })
        {
            var id = await world.ScalarAsync<int>($"SELECT SalesFieldSessionId FROM dbo.SalesFieldSession WHERE PublicId = '{session.PublicId}'");
            await world.ExecAsync($"""
                INSERT dbo.SalesFieldPing (TenantId, SalesFieldSessionId, CapturedAtUtc, Latitude, Longitude) VALUES
                    ({world.TenantId}, {id}, '{Lit(now.AddDays(-61))}', 18.1, -66.1), ({world.TenantId}, {id}, '{Lit(now.AddDays(-1))}', 18.1, -66.1)
                """);
        }
        Assert.Equal(1, await Field(w, f => f.PurgeAsync(default)));
        Assert.Equal(1, await w.CountAsync("SalesFieldPing"));
        Assert.Equal(2, await b.CountAsync("SalesFieldPing"));

        // el trabajo nocturno de limpieza también los borra (la otra compañía, en su propia corrida)
        await using (var s = b.Scope())
        {
            var job = new DriverTrackingPurgeJob();
            var summary = await job.RunAsync(new JobRunContext(b.TenantId, "prueba", s.Get<IServiceProvider>(), now), default);
            Assert.Contains("1 puntos de vendedores", summary);
        }
        Assert.Equal(1, await b.CountAsync("SalesFieldPing"));
        // las jornadas se quedan
        Assert.Equal(1, await w.CountAsync("SalesFieldSession"));
    }

    // ---------------------------------------------------------------- informe

    [SqlServerFact]
    public async Task The_report_shows_days_session_detail_and_coverage_from_data_recorded_by_the_service()
    {
        var w = await fx.NewWorldAsync("Ruta informe", products: 1);
        int routeId, repId;
        await using (var s = w.Scope())
        {
            var route = new SalesRoute { TenantId = w.TenantId, Name = "Metro", IsActive = true };
            s.Db.Set<SalesRoute>().Add(route);
            await s.Db.SaveChangesAsync();
            var rep = new SalesRep { TenantId = w.TenantId, Name = "Vendedor Metro", SalesRouteId = route.SalesRouteId, UserId = w.UserId, IsActive = true };
            s.Db.Set<SalesRep>().Add(rep);
            await s.Db.SaveChangesAsync();
            (routeId, repId) = (route.SalesRouteId, rep.SalesRepId);
        }
        await w.ExecAsync($"UPDATE dbo.Client SET SalesRepId = {repId} WHERE ClientId = {w.ClientId}");
        var clientA = (w.ClientId, w.ClientPublicId);
        var clientB = await ClientAsync(w, "RB", "Colmado B", 18.1001m, -66.18m, repId);
        var clientC = await ClientAsync(w, "RC", "Colmado C (sin visitar)", repId: repId);
        var clientD = await ClientAsync(w, "RD", "Colmado D (de otro)");

        // la jornada, con su inicio 3 horas atrás
        var session = await StartAsync(w, SalesFieldCodes.ModeTrack);
        var S = DateTime.UtcNow.AddHours(-3);
        S = new DateTime(S.Ticks - S.Ticks % TimeSpan.TicksPerSecond, DateTimeKind.Utc);
        await BackdateAsync(w, session.PublicId, S);
        DateTime M(int minutes) => S.AddMinutes(minutes);

        var pings = new List<SalesFieldPointDto>
        {
            Pt(M(5), 18.02m, -66.2m), Pt(M(10), 18.04m, -66.2m), Pt(M(15), 18.06m, -66.2m), Pt(M(20), 18.08m, -66.2m), Pt(M(25), 18.1m, -66.2m),   // hacia A
            Pt(M(35), 18.1m, -66.2m), Pt(M(45), 18.1m, -66.2m), Pt(M(55), 18.1m, -66.2m),                                                         // en A
            Pt(M(70), 18.1m, -66.19m), Pt(M(80), 18.1m, -66.18m),                                                                                 // hacia B
            Pt(M(95), 18.1m, -66.18m), Pt(M(105), 18.1005m, -66.18m), Pt(M(110), 18.1008m, -66.18m), Pt(M(115), 18.105m, -66.18m),               // en B y se va
        };
        Assert.Equal(pings.Count, (await Field(w, f => f.AddPingsAsync(session.PublicId, new SalesFieldPingsRequest(pings), default))).Accepted);
        var vA = await Field(w, f => f.AddVisitAsync(session.PublicId, new SalesFieldVisitRequest(clientA.ClientPublicId, 18.1m, -66.2m, null, "MANUAL", M(30)), default));
        await Field(w, f => f.LeaveAsync(session.PublicId, vA.PublicId, new SalesFieldLeaveRequest(M(60)), default));
        var vB = await Field(w, f => f.AddVisitAsync(session.PublicId, new SalesFieldVisitRequest(clientB.PublicId, 18.1m, -66.18m, null, "SUGGESTED", M(90)), default));
        var vD = await Field(w, f => f.AddVisitAsync(session.PublicId, new SalesFieldVisitRequest(clientD.PublicId, 18.2m, -66.18m, null, "MANUAL", M(150), "Cliente nuevo"), default));
        var ended = await Field(w, f => f.EndAsync(session.PublicId, null, default));
        var end = ended.EndedAtUtc!.Value;

        // dos órdenes solicitadas para A (y un borrador que no cuenta), capturadas por el vendedor durante la visita
        var orders = new List<Guid>();
        await using (var s = w.Scope())
        {
            var svc = s.Get<SalesOrderService>();
            for (var i = 0; i < 3; i++)
            {
                var draft = await svc.CreateAsync(new SalesOrderRequest(w.WarehousePublicId, w.ClientPublicId, ConsigneePublicId: w.ConsigneePublicId,
                    Lines: new[] { new SalesOrderLineRequest(w.Products[0].PublicId, 1m + i) }, DeliveryMode: SalesDeliveryModes.Delivery), default);
                if (i < 2) await svc.RequestAsync(draft.PublicId, null, default);
                orders.Add(draft.PublicId);
            }
        }
        foreach (var o in orders)
            await w.ExecAsync($"UPDATE dbo.SalesOrder SET RequestedAtUtc = CASE WHEN RequestedAtUtc IS NULL THEN NULL ELSE '{Lit(M(40))}' END, CreatedAtUtc = '{Lit(M(38))}' WHERE PublicId = '{o}'");
        var orderTotal = await w.ScalarAsync<decimal>($"SELECT SUM(Subtotal + TaxAmount + ShippingCharge + ShippingTaxAmount) FROM dbo.SalesOrder WHERE TenantId = {w.TenantId} AND RequestedAtUtc IS NOT NULL");
        Assert.True(orderTotal > 0);

        // ---- jornadas
        DateOnly day, today;
        await using (var s = w.Scope())
        {
            var clock = s.Get<ITenantClock>();
            (day, today) = (clock.DayOf(S), clock.Today);
        }
        var days = await Report(w, r => r.DaysAsync(day, today, null, null, default));
        var row = Assert.Single(days.Rows);
        var samples = pings.Select(p => new GeoSample(p.CapturedAtUtc, (double)p.Lat, (double)p.Lng)).ToList();
        var expectedKm = Math.Round((decimal)R.PathKm(samples), 2);
        Assert.Equal((session.PublicId, day, w.UserId, routeId, "Metro", SalesFieldCodes.ModeTrack, false, SalesFieldCodes.EndUser),
            (row.SessionPublicId, row.Date, row.UserId, row.SalesRouteId!.Value, row.SalesRouteName, row.Mode, row.IsOpen, row.EndReason));
        Assert.Equal((3, 3, 2), (row.VisitCount, row.ClientCount, row.LocationsUpdated));
        Assert.Equal((expectedKm, false), (row.Km!.Value, row.KmEstimated));
        Assert.True(expectedKm > 10m);   // ≈ 11.1 km hacia A, ≈ 2.1 km hacia B, más lo que se movió en B
        var field = R.Minutes(S, end);
        Assert.InRange(row.FieldMinutes, 180, 182);
        Assert.Equal(field, row.FieldMinutes);
        // A 30 (marcada) + B 20 (estimada: último punto a ≤ 150 m) + D hasta el cierre (estimada)
        Assert.Equal(30 + 20 + R.Minutes(M(150), end), row.VisitMinutes);
        Assert.Equal(row.FieldMinutes - row.VisitMinutes, row.TravelMinutes);
        Assert.True(row.HasEstimatedVisits);
        Assert.Equal((2, orderTotal), (row.OrderCount, row.OrderTotal));
        Assert.Equal((1, 1, 3, 3, 2, 2, orderTotal), (days.Totals.Sessions, days.Totals.Sellers, days.Totals.VisitCount, days.Totals.ClientCount,
            days.Totals.LocationsUpdated, days.Totals.OrderCount, days.Totals.OrderTotal));
        Assert.Contains(days.Sellers, x => x.UserId == w.UserId);
        Assert.Single((await Report(w, r => r.DaysAsync(day, today, null, routeId, default))).Rows);
        Assert.Empty((await Report(w, r => r.DaysAsync(day, today, null, routeId + 100_000, default))).Rows);
        Assert.Empty((await Report(w, r => r.DaysAsync(day, today, w.UserId + 100_000, null, default))).Rows);
        var range = await Assert.ThrowsAsync<ValidationException>(() => Report(w, r => r.DaysAsync(today, today.AddDays(-1), null, null, default)));
        Assert.Equal(R.DateRangeInvalidMessage, range.Message);

        // ---- detalle
        var detail = await Report(w, r => r.SessionAsync(session.PublicId, default));
        Assert.Equal(row, detail.Header);
        Assert.Equal(new[] { 1, 2, 3 }, detail.Visits.Select(v => v.Seq));
        Assert.Equal(new[] { vA.PublicId, vB.PublicId, vD.PublicId }, detail.Visits.Select(v => v.VisitPublicId));
        var a = detail.Visits[0];
        Assert.Equal((w.ClientPublicId, "C1", "Metro", false, 30, (int?)null, true, 2, orderTotal),
            (a.ClientPublicId, a.ClientCode, a.SalesRouteName, a.LeftEstimated, a.DurationMinutes!.Value, a.DistanceToClientM, a.ClientLocationUpdated, a.OrderCount, a.OrderTotal));
        Assert.Equal(30, a.MinutesFromPrevious);
        var toA = samples.Where(p => p.AtUtc < M(30)).Append(new GeoSample(M(30), 18.1, -66.2)).ToList();
        Assert.Equal(Math.Round((decimal)R.PathKm(toA), 2), a.KmFromPrevious);
        var bRow = detail.Visits[1];
        Assert.Equal((SalesFieldCodes.SourceSuggested, true, M(110), 20, false, 0), (bRow.Source, bRow.LeftEstimated, bRow.LeftAtUtc!.Value, bRow.DurationMinutes!.Value, bRow.ClientLocationUpdated, bRow.OrderCount));
        Assert.InRange(bRow.DistanceToClientM!.Value, 10, 12);
        Assert.Equal(30, bRow.MinutesFromPrevious);   // de la salida de A (M60) a la llegada a B (M90)
        var d = detail.Visits[2];
        Assert.Equal((true, end, "Cliente nuevo", (string?)null), (d.LeftEstimated, d.LeftAtUtc!.Value, d.Note, d.SalesRouteName));
        Assert.Equal((pings.Count, false, pings.Count), (detail.PathPointCount, detail.PathReduced, detail.Path.Count));
        Assert.Equal(M(5), detail.Path[0].CapturedAtUtc);
        await Assert.ThrowsAsync<NotFoundException>(() => Report(w, r => r.SessionAsync(Guid.NewGuid(), default)));

        // ---- cobertura: A, B y C son suyos (por su representante); visitó A y B y además D (que no es suyo)
        var cov = await Report(w, r => r.CoverageAsync(day, today, w.UserId, default));
        var seller = Assert.Single(cov.Sellers);
        Assert.Equal((w.UserId, 3, 2, 1, 66.7m, 1), (seller.UserId, seller.AssignedClients, seller.VisitedClients, seller.MissingClients, seller.CoveragePct!.Value, seller.OtherClientsVisited));
        var missing = Assert.Single(seller.NotVisited);
        Assert.Equal((clientC.PublicId, (DateTime?)null, false), (missing.ClientPublicId, missing.LastVisitAtUtc, missing.HasLocation));
        Assert.Equal((3, 2, 1, 66.7m), (cov.Totals.AssignedClients, cov.Totals.VisitedClients, cov.Totals.MissingClients, cov.Totals.CoveragePct!.Value));
        // un período sin visitas: faltan los tres, con su última visita
        var later = await Report(w, r => r.CoverageAsync(today.AddDays(1), today.AddDays(2), w.UserId, default));
        var all = Assert.Single(later.Sellers).NotVisited;
        Assert.Equal(3, all.Count);
        Assert.Equal(M(30), all.Single(x => x.ClientPublicId == w.ClientPublicId).LastVisitAtUtc);
        Assert.Equal(M(90), all.Single(x => x.ClientPublicId == clientB.PublicId).LastVisitAtUtc);
        Assert.True(all.Single(x => x.ClientPublicId == w.ClientPublicId).HasLocation);   // la llegada MANUAL le puso ubicación
    }

    // ---------------------------------------------------------------- visita sin rastreo (2026-12-15)

    [SqlServerFact]
    public async Task An_untracked_visit_needs_no_location_nor_open_session_and_the_report_tolerates_it()
    {
        var w = await fx.NewWorldAsync("Ruta sin rastreo", products: 1);
        var a = await ClientAsync(w, "SA", "Farmacia A", 18.2m, -66.3m);
        var b = await ClientAsync(w, "SB", "Farmacia B");
        var now = DateTime.UtcNow;
        now = new DateTime(now.Ticks - now.Ticks % TimeSpan.TicksPerSecond, DateTimeKind.Utc);
        DateOnly dayA, dayB, today;
        await using (var s = w.Scope())
        {
            var clock = s.Get<ITenantClock>();
            (dayA, dayB, today) = (clock.DayOf(now.AddMinutes(-30)), clock.DayOf(now.AddMinutes(-50)), clock.Today);
        }

        // sin jornada abierta: va a la jornada «Sin rastreo» del día, ya cerrada; no toca la ubicación del cliente
        var vA = await Field(w, f => f.AddUntrackedVisitAsync(new SalesFieldUntrackedVisitRequest(a.PublicId, now.AddMinutes(-30), now.AddMinutes(-10), " Sin señal "), default));
        Assert.Equal((true, (decimal?)null, (decimal?)null, (int?)null, false, "Sin señal", SalesFieldCodes.SourceManual),
            (vA.Untracked, vA.Latitude, vA.Longitude, vA.DistanceToClientM, vA.ClientLocationUpdated, vA.Note, vA.Source));
        Assert.Equal((now.AddMinutes(-30), now.AddMinutes(-10)), (vA.ArrivedAtUtc, vA.LeftAtUtc!.Value));
        Assert.Equal("18.200000|-66.300000", await w.ScalarAsync<string>($"SELECT CONCAT(GeoLatitude, '|', GeoLongitude) FROM dbo.Client WHERE ClientId = {a.Id}"));
        Assert.False((await Field(w, f => f.CurrentAsync(default))).Active);   // no abre jornada
        // la app reintenta: la misma visita
        Assert.Equal(vA.PublicId, (await Field(w, f => f.AddUntrackedVisitAsync(new SalesFieldUntrackedVisitRequest(a.PublicId, now.AddMinutes(-30)), default))).PublicId);

        // otra, más temprano y sin salida: misma jornada del día (se estira el inicio)
        var vB = await Field(w, f => f.AddUntrackedVisitAsync(new SalesFieldUntrackedVisitRequest(b.PublicId, now.AddMinutes(-50)), default));
        Assert.Null(vB.LeftAtUtc);
        if (dayA == dayB)
        {
            Assert.Equal(1, await w.CountAsync("SalesFieldSession", $"Mode = N'{SalesFieldCodes.ModeNoTrack}'"));
            Assert.Equal($"{Lit(now.AddMinutes(-50))}|{Lit(now.AddMinutes(-10))}|USER", await w.ScalarAsync<string>(
                $"SELECT CONCAT(FORMAT(StartedAtUtc, 'yyyy-MM-ddTHH:mm:ss.fffffff'), '|', FORMAT(EndedAtUtc, 'yyyy-MM-ddTHH:mm:ss.fffffff'), '|', EndReason) FROM dbo.SalesFieldSession WHERE Mode = N'NOTRACK' AND TenantId = {w.TenantId}"));
        }
        if (dayA == today && dayB == today)
            Assert.Equal(new[] { vB.PublicId, vA.PublicId }, (await Field(w, f => f.UntrackedTodayAsync(default))).Select(v => v.PublicId));

        // la salida sin decir la jornada; corre el cierre de la jornada «Sin rastreo»
        var left = await Field(w, f => f.LeaveVisitAsync(vB.PublicId, new SalesFieldLeaveRequest(now.AddMinutes(-5)), default));
        Assert.Equal(now.AddMinutes(-5), left.LeftAtUtc!.Value);
        Assert.Equal(now.AddMinutes(-5), await w.ScalarAsync<DateTime>($"SELECT EndedAtUtc FROM dbo.SalesFieldSession s JOIN dbo.SalesFieldVisit v ON v.SalesFieldSessionId = s.SalesFieldSessionId WHERE v.PublicId = '{vB.PublicId}'"));
        var otherUser = await w.AddUserAsync("Otro vendedor sin rastreo");
        await Assert.ThrowsAsync<NotFoundException>(() => Field(w, f => f.LeaveVisitAsync(vB.PublicId, null, default), otherUser));

        // validaciones
        async Task<string> Bad(SalesFieldUntrackedVisitRequest r) => (await Assert.ThrowsAsync<ValidationException>(() => Field(w, f => f.AddUntrackedVisitAsync(r, default)))).Message;
        Assert.Equal(R.ClientRequiredMessage, await Bad(new SalesFieldUntrackedVisitRequest(null)));
        Assert.Equal(R.ArrivedInFutureMessage, await Bad(new SalesFieldUntrackedVisitRequest(a.PublicId, now.AddHours(1))));
        Assert.Equal(R.UntrackedTooOldMessage, await Bad(new SalesFieldUntrackedVisitRequest(a.PublicId, now.AddHours(-25))));
        Assert.Equal(R.LeftBeforeArrivedMessage, await Bad(new SalesFieldUntrackedVisitRequest(a.PublicId, now.AddMinutes(-20), now.AddMinutes(-25))));
        Assert.Equal(R.LeftInFutureMessage, await Bad(new SalesFieldUntrackedVisitRequest(a.PublicId, now.AddMinutes(-20), now.AddHours(1))));
        Assert.Equal(R.NoteTooLongMessage, await Bad(new SalesFieldUntrackedVisitRequest(a.PublicId, Note: new string('x', 501))));
        await Assert.ThrowsAsync<NotFoundException>(() => Field(w, f => f.AddUntrackedVisitAsync(new SalesFieldUntrackedVisitRequest(Guid.NewGuid()), default)));

        // con una jornada abierta: va a esa jornada (sin ubicación) y su salida no se estima
        var open = await StartAsync(w, SalesFieldCodes.ModeCheckin);
        await BackdateAsync(w, open.PublicId, now.AddMinutes(-4));
        var vC = await Field(w, f => f.AddUntrackedVisitAsync(new SalesFieldUntrackedVisitRequest(b.PublicId, now.AddMinutes(-3)), default));
        var cur = await Field(w, f => f.CurrentAsync(default));
        Assert.Equal(vC.PublicId, Assert.Single(cur.Session!.Visits).PublicId);
        Assert.True(cur.Session.Visits[0].Untracked);
        var openDetail = await Report(w, r => r.SessionAsync(open.PublicId, default));
        var c = Assert.Single(openDetail.Visits);
        Assert.Equal((true, (DateTime?)null, false, (int?)null, (decimal?)null), (c.Untracked, c.LeftAtUtc, c.LeftEstimated, c.DurationMinutes, c.KmFromPrevious));

        // el informe: la jornada «Sin rastreo» sin km, con sus visitas sin ubicación y la duración solo de las salidas marcadas
        var noTrackId = await w.ScalarAsync<Guid>($"SELECT TOP 1 s.PublicId FROM dbo.SalesFieldSession s JOIN dbo.SalesFieldVisit v ON v.SalesFieldSessionId = s.SalesFieldSessionId WHERE v.PublicId = '{vA.PublicId}'");
        var detail = await Report(w, r => r.SessionAsync(noTrackId, default));
        Assert.Equal(SalesFieldCodes.ModeNoTrack, detail.Header.Mode);
        Assert.Null(detail.Header.Km);
        Assert.All(detail.Visits, v => Assert.True(v.Untracked && v.Latitude is null && v.Longitude is null && v.KmFromPrevious is null && !v.LeftEstimated));
        Assert.Equal(20, detail.Visits.Single(v => v.VisitPublicId == vA.PublicId).DurationMinutes);
        Assert.Equal(detail.Visits.Count, detail.Header.UntrackedVisits);
        Assert.Empty(detail.Path);
        var days = await Report(w, r => r.DaysAsync(dayB, today, null, null, default));
        Assert.Contains(days.Rows, x => x.SessionPublicId == noTrackId && x.Mode == SalesFieldCodes.ModeNoTrack && x.Km == null);

        // la base: las coordenadas van las dos o ninguna, y el modo NOTRACK se admite
        var half = await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync($"UPDATE dbo.SalesFieldVisit SET Latitude = 18 WHERE PublicId = '{vA.PublicId}'"));
        Assert.Equal(547, half.Number);
    }
}
