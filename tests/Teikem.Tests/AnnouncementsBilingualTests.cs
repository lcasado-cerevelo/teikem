using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Identity;
using Teikem.Domain.Notifications;
using Teikem.Domain.Security;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Localization;
using Teikem.Infrastructure.Messaging;
using Teikem.Infrastructure.Notifications;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

// Mensajes bilingües F6 (M1): anuncios con versión en inglés opcional. Reglas puras (validación y qué versión recibe cada idioma) y la sección de update.sql.
public class AnnouncementsBilingualTests
{
    private static ValidationException Invalid(Action act) => Assert.Throws<ValidationException>(act);
    private static (string?, string?) V(string? a, string? b) => (a, b);

    [Fact]
    public void Exact_messages_of_the_english_version()
    {
        Assert.Equal("Escriba el título del aviso en inglés.", AnnouncementService.TitleEnRequiredMessage);
        Assert.Equal("El título del aviso en inglés no puede pasar de 150 caracteres.", AnnouncementService.TitleEnTooLongMessage);
        Assert.Equal("El texto del aviso en inglés no puede pasar de 1000 caracteres.", AnnouncementService.BodyEnTooLongMessage);
        Assert.Equal("Escriba también el texto del aviso en inglés.", AnnouncementService.BodyEnRequiredMessage);
        Assert.Equal("Escriba también el texto del aviso en español.", AnnouncementService.BodyRequiredForEnMessage);
    }

    [Fact]
    public void The_english_version_is_optional_trimmed_and_both_versions_say_the_same_thing()
    {
        Assert.Equal(V(null, null), AnnouncementService.EnglishVersion(null, null, "Texto"));
        Assert.Equal(V(null, null), AnnouncementService.EnglishVersion("   ", " ", null));
        Assert.Equal(V("Closing", null), AnnouncementService.EnglishVersion("  Closing ", null, null));
        Assert.Equal(V("Closing", "Bring your reports."), AnnouncementService.EnglishVersion("Closing", " Bring your reports. ", "Traigan sus reportes."));

        var e = Invalid(() => AnnouncementService.EnglishVersion(null, "Text only", "Texto"));
        Assert.Equal(("titleEn", AnnouncementService.TitleEnRequiredMessage), (e.Errors!.Keys.Single(), e.Message));
        Assert.Equal(AnnouncementService.TitleEnTooLongMessage, Invalid(() => AnnouncementService.EnglishVersion(new string('t', 151), null, null)).Message);
        Assert.Equal(AnnouncementService.BodyEnTooLongMessage, Invalid(() => AnnouncementService.EnglishVersion("T", new string('x', 1001), "Texto")).Message);
        Assert.Equal(AnnouncementService.BodyEnRequiredMessage, Invalid(() => AnnouncementService.EnglishVersion("Closing", null, "Traigan sus reportes.")).Message);
        Assert.Equal(AnnouncementService.BodyRequiredForEnMessage, Invalid(() => AnnouncementService.EnglishVersion("Closing", "Bring your reports.", null)).Message);
                Assert.Equal(V(new string('t', 150), new string('x', 1000)), AnnouncementService.EnglishVersion(new string('t', 150), new string('x', 1000), "B"));   // mismos límites que el principal
    }

    [Fact]
    public void Each_language_gets_its_version_and_without_english_everybody_gets_the_main_text()
    {
        var both = new Announcement { Title = "Cierre", Body = "Traigan sus reportes.", TitleEn = "Closing", BodyEn = "Bring your reports." };
        Assert.Equal(((string, string?))("Closing", "Bring your reports."), AnnouncementService.TextFor(both, "en"));
        Assert.Equal(((string, string?))("Cierre", "Traigan sus reportes."), AnnouncementService.TextFor(both, "es"));
        var old = new Announcement { Title = "Cierre", Body = null };   // guardado antes de F6: sin versión en inglés
        Assert.Equal(((string, string?))("Cierre", null), AnnouncementService.TextFor(old, "en"));
        Assert.Equal(((string, string?))("Cierre", null), AnnouncementService.TextFor(old, "es"));
    }

    internal static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var start = sql.IndexOf("2026-12-03 — Mensajes bilingües F6 (M1)", StringComparison.Ordinal);
        Assert.True(start >= 0, "Falta la sección «Mensajes bilingües F6 (M1)».");
        return SqlSections.From(sql, sql.LastIndexOf("/* ---", start, StringComparison.Ordinal));   // desde la apertura del comentario: se puede ejecutar tal cual
    }

    [Fact]
    public void Update_sql_section_only_adds_the_two_nullable_columns_idempotently_after_F2()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql"));
        Assert.True(sql.IndexOf("Mensajes bilingües F6 (M1)", StringComparison.Ordinal) > sql.IndexOf("Mensajes bilingües F2 (P1)", StringComparison.Ordinal));
        var s = Section();
        Assert.Contains("IF COL_LENGTH(N'dbo.Announcement', N'TitleEn') IS NULL\n    ALTER TABLE dbo.Announcement ADD TitleEn NVARCHAR(150) NULL;", s);
        Assert.Contains("IF COL_LENGTH(N'dbo.Announcement', N'BodyEn') IS NULL\n    ALTER TABLE dbo.Announcement ADD BodyEn NVARCHAR(1000) NULL;", s);
        Assert.DoesNotContain("DELETE", s, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("DROP ", s, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("UPDATE ", s, StringComparison.OrdinalIgnoreCase);   // lo ya guardado no se migra
    }
}

/// <summary>Mensajes bilingües F6 (M1) contra SQL Server REAL: cada destinatario recibe el aviso en su idioma preferido; lo viejo sigue funcionando.</summary>
public sealed class AnnouncementsBilingualSqlTests(MessagingSqlFixture fx) : IClassFixture<MessagingSqlFixture>, IAsyncLifetime
{
    private static int _seed = 9000;
    private static int NextId() => Interlocked.Increment(ref _seed);
    private int A;
    private readonly CapturingLiveNotifier _live = new();

    public async Task InitializeAsync()
    {
        if (fx.ConnectionString is null) return;
        A = await fx.NewTenantAsync("Compañía F6");
    }

    public Task DisposeAsync() => Task.CompletedTask;

    private async Task<int> UserAsync(string name, string lang)
    {
        await using var db = fx.NewDb(new TenantContext { TenantId = A });
        var mail = $"{name.ToLowerInvariant().Replace(' ', '.')}{NextId()}@x.com";
        var u = new ApplicationUser { UserName = mail, Email = mail, FullName = name, IsActive = true, PreferredLang = lang };
        db.Users.Add(u);
        await db.SaveChangesAsync();
        db.UserTenants.Add(new UserTenant { UserId = u.Id, TenantId = A, StatusCodeId = 1 });
        await db.SaveChangesAsync();
        return u.Id;
    }

    private (AnnouncementService Svc, NotificationInboxService Inbox, Teikem.Infrastructure.Persistence.TeikemDbContext Db) As(int userId, string screenLang = "es")
    {
        var db = fx.NewDb(new TenantContext { TenantId = A, UserId = userId, Lang = screenLang });
        var ctx = db.TenantOf();
        var messaging = new MessagingService(db, ctx, new PresenceService(db), _live);
        return (new AnnouncementService(db, ctx, messaging, _live, new LanguageResolver(db, ctx)),
            new NotificationInboxService(db, ctx, new NotificationEventCatalog(new INotificationEventProvider[] { new TestEventProvider() })), db);
    }

    private async Task<UserNotification> BellOf(int userId, Guid announcement)
    {
        await using var db = fx.NewDb(new TenantContext { TenantId = A });
        var id = await db.Announcements.AsNoTracking().Where(a => a.PublicId == announcement).Select(a => a.AnnouncementId).SingleAsync();
        return await db.UserNotifications.AsNoTracking().SingleAsync(n => n.UserId == userId && n.AnnouncementId == id);
    }

    [SqlServerFact]
    public async Task Spanish_only_reaches_everybody_in_spanish_even_who_reads_in_english()
    {
        var ana = await UserAsync("Ana", "es");
        var es = await UserAsync("Luis", "es");
        var en = await UserAsync("John", "en");
        var (svc, _, db) = As(ana);
        await using var _ = db;
        _live.Pushes.Clear();
        var sent = await svc.SendAsync(new AnnouncementRequest(new[] { es, en }, null, null, "Cierre mañana", "Traigan sus reportes."), default);
        Assert.Null(sent.TitleEn);
        Assert.Null(sent.BodyEn);
        foreach (var uid in new[] { es, en })
        {
            var n = await BellOf(uid, sent.PublicId);
            Assert.Equal(("Cierre mañana", "Traigan sus reportes."), (n.Title, n.Body));
        }
        var push = Assert.Single(_live.Pushes, p => p.Event == AnnouncementService.LiveEvent);   // una sola versión: un solo empuje
        Assert.Equal(new[] { es, en }.OrderBy(i => i), push.UserIds);
        Assert.Equal("Cierre mañana", push.Payload.Preview);
    }

    [SqlServerFact]
    public async Task With_both_versions_each_person_gets_the_one_of_their_preferred_language_not_the_senders_screen()
    {
        var ana = await UserAsync("Ana", "es");
        var es = await UserAsync("Luis", "es");
        var en = await UserAsync("John", "en");
        var (svc, _, db) = As(ana, screenLang: "en");   // quien envía tiene la pantalla en inglés: no cuenta
        await using var _ = db;
        _live.Pushes.Clear();
        var sent = await svc.SendAsync(new AnnouncementRequest(null, null, true, " Cierre mañana ", "Traigan sus reportes.", " Closing tomorrow ", "Bring your reports."), default);
        Assert.Equal(("Cierre mañana", "Traigan sus reportes.", "Closing tomorrow", "Bring your reports."), (sent.Title, sent.Body, sent.TitleEn, sent.BodyEn));

        var nEs = await BellOf(es, sent.PublicId);
        Assert.Equal(("Cierre mañana", "Traigan sus reportes."), (nEs.Title, nEs.Body));
        var nEn = await BellOf(en, sent.PublicId);
        Assert.Equal(("Closing tomorrow", "Bring your reports."), (nEn.Title, nEn.Body));

        // la campanita de John (aunque tenga la pantalla en español) dice lo guardado para él
        var (_, johnInbox, jdb) = As(en, screenLang: "es");
        await using var _j = jdb;
        var item = Assert.Single((await johnInbox.ListAsync(false, 0, 20, default)).Items);
        Assert.Equal(("Closing tomorrow", "Bring your reports.", "Ana"), (item.Title, item.Body, item.FromName));

        // en vivo: un empuje por versión, con el título en el idioma de cada quien
        var pushes = _live.Pushes.Where(p => p.Event == AnnouncementService.LiveEvent).ToList();
        Assert.Equal(2, pushes.Count);
        Assert.Equal(new[] { es }, pushes.Single(p => p.Payload.Preview == "Cierre mañana").UserIds);
        Assert.Equal(new[] { en }, pushes.Single(p => p.Payload.Preview == "Closing tomorrow").UserIds);

        // el historial de quien anuncia trae las dos versiones
        var h = Assert.Single((await svc.ListAsync(0, 25, default)).Items, a => a.PublicId == sent.PublicId);
        Assert.Equal(("Cierre mañana", "Traigan sus reportes.", "Closing tomorrow", "Bring your reports."), (h.Title, h.Body, h.TitleEn, h.BodyEn));
    }

    [SqlServerFact]
    public async Task Title_only_in_both_languages_and_a_person_without_a_valid_language_falls_to_the_company()
    {
        var ana = await UserAsync("Ana", "es");
        var en = await UserAsync("John", "en");
        var raro = await UserAsync("Raro", "es");
        await using (var db0 = fx.NewDb(new TenantContext { TenantId = A }))
        {
            await db0.Database.ExecuteSqlInterpolatedAsync($"UPDATE dbo.AspNetUsers SET PreferredLang = N'xx' WHERE Id = {raro}");   // la base desechable no tiene el CHECK
            await db0.Database.ExecuteSqlInterpolatedAsync($"UPDATE dbo.Tenant SET DefaultLangCode = 'en' WHERE TenantId = {A}");
        }
        try
        {
            var (svc, _, db) = As(ana);
            await using var _ = db;
            var sent = await svc.SendAsync(new AnnouncementRequest(new[] { en, raro }, null, null, "Inventario", null, "Inventory", null), default);
            var nEn = await BellOf(en, sent.PublicId);
            Assert.Equal("Inventory", nEn.Title);
            Assert.Null(nEn.Body);
            Assert.Equal("Inventory", (await BellOf(raro, sent.PublicId)).Title);   // sin idioma válido: el de la compañía (inglés)
        }
        finally
        {
            await using var db1 = fx.NewDb(new TenantContext { TenantId = A });
            await db1.Database.ExecuteSqlInterpolatedAsync($"UPDATE dbo.Tenant SET DefaultLangCode = 'es' WHERE TenantId = {A}");
        }
    }

    [SqlServerFact]
    public async Task Validations_of_the_english_version_use_the_exact_messages_and_nothing_is_saved()
    {
        var ana = await UserAsync("Ana", "es");
        var luis = await UserAsync("Luis", "en");
        var (svc, _, db) = As(ana);
        await using var _ = db;
        AnnouncementRequest R(string? text = null, string? titleEn = null, string? textEn = null) => new(new[] { luis }, null, null, "Título", text, titleEn, textEn);
        async Task<ValidationException> Invalid(AnnouncementRequest r) => await Assert.ThrowsAsync<ValidationException>(() => svc.SendAsync(r, default));

        Assert.Equal("Escriba el título del aviso en inglés.", (await Invalid(R(textEn: "Text"))).Message);
        Assert.Equal("El título del aviso en inglés no puede pasar de 150 caracteres.", (await Invalid(R(titleEn: new string('t', 151)))).Message);
        Assert.Equal("El texto del aviso en inglés no puede pasar de 1000 caracteres.", (await Invalid(R("Texto", "Title", new string('x', 1001)))).Message);
        Assert.Equal("Escriba también el texto del aviso en inglés.", (await Invalid(R("Texto", "Title"))).Message);
        Assert.Equal("Escriba también el texto del aviso en español.", (await Invalid(R(null, "Title", "Text"))).Message);
        Assert.Equal("Escriba el título del aviso.", (await Assert.ThrowsAsync<ValidationException>(() => svc.SendAsync(new AnnouncementRequest(new[] { luis }, null, null, " ", null, "Title"), default))).Message);   // el principal sigue obligatorio

        await using var check = fx.NewDb(new TenantContext { TenantId = A });
        Assert.Equal(0, await check.Announcements.CountAsync(a => a.SentBy == ana));
        Assert.Equal(0, await check.UserNotifications.CountAsync(n => n.UserId == luis));
    }

    [SqlServerFact]
    public async Task An_old_announcement_without_english_is_listed_as_before()
    {
        var ana = await UserAsync("Ana", "es");
        await using (var db0 = fx.NewDb(new TenantContext { TenantId = A }))
        {
            db0.Announcements.Add(new Announcement { PublicId = Guid.NewGuid(), TenantId = A, Title = "Aviso viejo", Body = "De antes de F6", SentBy = ana, SentAtUtc = DateTime.UtcNow, AudienceText = "Luis", RecipientCount = 1 });
            await db0.SaveChangesAsync();
        }
        var (svc, _, db) = As(ana);
        await using var _ = db;
        var old = Assert.Single((await svc.ListAsync(0, 200, default)).Items, a => a.Title == "Aviso viejo");
        Assert.Equal("De antes de F6", old.Body);
        Assert.Null(old.TitleEn);
        Assert.Null(old.BodyEn);
    }

    [SqlServerFact]
    public async Task The_update_sql_section_adds_the_columns_and_running_it_twice_changes_nothing()
    {
        await using var c = new SqlConnection(fx.ConnectionString);
        await c.OpenAsync();
        async Task Exec(string sql) { await using var cmd = c.CreateCommand(); cmd.CommandText = sql; await cmd.ExecuteNonQueryAsync(); }
        async Task<string> Columns()
        {
            await using var cmd = c.CreateCommand();
            cmd.CommandText = "SELECT STRING_AGG(name + ':' + TYPE_NAME(user_type_id) + ':' + CAST(max_length AS varchar(10)) + ':' + CAST(is_nullable AS varchar(1)), ',') WITHIN GROUP (ORDER BY name) "
                + "FROM sys.columns WHERE object_id = OBJECT_ID('dbo.Announcement') AND name IN ('TitleEn', 'BodyEn')";
            return (string)(await cmd.ExecuteScalarAsync())!;
        }
        var batches = Regex.Split(AnnouncementsBilingualTests.Section(), @"^\s*GO\s*$", RegexOptions.Multiline).Select(b => b.Trim()).Where(b => b.Length > 0).ToList();
        Assert.Equal(2, batches.Count);
        await Exec("ALTER TABLE dbo.Announcement DROP COLUMN TitleEn, BodyEn;");   // la base desechable de esta clase: como una base de antes de F6
        try
        {
            foreach (var b in batches) await Exec(b);
        }
        finally
        {
            await Exec("IF COL_LENGTH('dbo.Announcement', 'TitleEn') IS NULL ALTER TABLE dbo.Announcement ADD TitleEn NVARCHAR(150) NULL; "
                + "IF COL_LENGTH('dbo.Announcement', 'BodyEn') IS NULL ALTER TABLE dbo.Announcement ADD BodyEn NVARCHAR(1000) NULL;");   // las otras pruebas de la clase las necesitan
        }
        Assert.Equal("BodyEn:nvarchar:2000:1,TitleEn:nvarchar:300:1", await Columns());
        foreach (var b in batches) await Exec(b);   // segunda vez: nada cambia
        Assert.Equal("BodyEn:nvarchar:2000:1,TitleEn:nvarchar:300:1", await Columns());
    }
}
