using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Teikem.Domain.Constants;
using Teikem.Domain.Fleet;
using Teikem.Domain.Orders;
using Teikem.Domain.Trips;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Localization;
using Teikem.Infrastructure.Services;
using Teikem.Infrastructure.Trips;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Mensajes bilingües F4 (H1, plan §6.2-3, §6.4 y §6.5) — avisos al chofer y mensajes del escaneo en el idioma de quien los lee. Los avisos se siguen
/// guardando en español y se traducen al mostrarlos o al mandarlos: con SQL Server REAL (los tres scripts de producción; se omiten sin TEIKEM_TEST_SQLSERVER)
/// la bandeja del chofer sale en el idioma de su petición o, si la petición no trae idioma, en el suyo guardado; el push sale en el idioma de cada chofer
/// (con un IPushSender de prueba: nunca Firebase); el aviso que escribe la oficina (texto libre) no se toca. En memoria: el mensaje del escaneo por pieza y del
/// cierre del conteo en el idioma de la petición, traducido por partes (nunca medio en español), y en español igual que antes.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class DriverNoticeLanguageTests(RealOrdersFixture fx)
{
    private const string TripCode = "2026-0042";
    private const string OfficeText = "Nuevo manifiesto 2026-0042";   // la oficina escribió algo que parece del sistema: es texto libre y no se traduce

    private sealed class CapturingPush : IPushSender
    {
        public List<(string Token, string Title, string? Body)> Sent { get; } = new();
        public bool IsConfigured => true;
        public Task<PushOutcome> SendAsync(string deviceToken, string title, string? body, IReadOnlyDictionary<string, string>? data, CancellationToken ct)
        {
            Sent.Add((deviceToken, title, body));
            return Task.FromResult(PushOutcome.Sent);
        }
    }

    /// <summary>Un chofer con usuario (idioma guardado en su usuario) y tres avisos guardados en español: dos del sistema y uno de la oficina.</summary>
    private static async Task<(int DriverId, int UserId)> DriverWithNoticesAsync(RealWorld w, string name, string userLang)
    {
        var userId = await w.AddUserAsync(name);
        await w.ExecAsync($"UPDATE dbo.AspNetUsers SET PreferredLang = N'{userLang}' WHERE Id = {userId}");
        await using var s = w.Scope();
        var status = await s.Db.StatusCodes.AsNoTracking().Where(x => x.Entity == StatusDomains.DriverStatus && x.InternalCode == DriverStatuses.Active).Select(x => x.StatusCodeId).SingleAsync();
        // la ficha del chofer dice lo contrario de su usuario: manda el usuario (ForDriverAsync)
        var driver = new Driver { PublicId = Guid.NewGuid(), TenantId = w.TenantId, EmployeeCode = "D-" + name, FullName = "Chofer " + name, UserId = userId, StatusCodeId = status, PreferredLang = userLang == "en" ? "es" : "en", CreatedAtUtc = DateTime.UtcNow };
        s.Db.Drivers.Add(driver);
        await s.Db.SaveChangesAsync();
        var at = DateTime.UtcNow.AddMinutes(-5);
        s.Db.DriverNotices.AddRange(
            new DriverNotice { TenantId = w.TenantId, DriverId = driver.DriverId, Kind = DriverNoticeCodes.ManifestDispatched, Title = DriverNoticeRules.ManifestDispatchedTitle(TripCode), Body = DriverNoticeRules.ManifestDispatchedBody, CreatedAtUtc = at },
            new DriverNotice { TenantId = w.TenantId, DriverId = driver.DriverId, Kind = DriverNoticeCodes.StopAdded, Title = DriverNoticeRules.StopAddedTitle(TripCode), Body = DriverNoticeRules.StopAddedBody("ORD-7", "Farmacia (Ponce)"), CreatedAtUtc = at.AddMinutes(1) },
            new DriverNotice { TenantId = w.TenantId, DriverId = driver.DriverId, Kind = DriverNoticeCodes.Message, Title = OfficeText, Body = "Pase por la oficina antes de salir.", CreatedAtUtc = at.AddMinutes(2) });
        await s.Db.SaveChangesAsync();
        return (driver.DriverId, userId);
    }

    /// <summary>La bandeja del chofer como la pide su app: lang = null es una petición sin idioma.</summary>
    private static async Task<DriverNoticesDto> ListAsync(RealWorld w, int driverUserId, string? lang)
    {
        await using var s = w.Scope(driverUserId);
        if (lang is not null) (s.Tenant.Lang, s.Tenant.LangFromRequest) = (lang, true);
        return await s.Get<DriverNoticeService>().ListAsync(default);   // el servicio del DI real (con traductor y resolvedor de idioma)
    }

    private static void AssertEnglish(DriverNoticesDto list)
    {
        var byKind = list.Items.ToDictionary(n => n.Kind);
        Assert.Equal(("New manifest 2026-0042", "A manifest was dispatched to you. Open it in the app and accept it to leave."), (byKind[DriverNoticeCodes.ManifestDispatched].Title, byKind[DriverNoticeCodes.ManifestDispatched].Body));
        Assert.Equal(("New stop in 2026-0042", "Shipment ORD-7 (Farmacia (Ponce)) was added to your route. Review it in the app."), (byKind[DriverNoticeCodes.StopAdded].Title, byKind[DriverNoticeCodes.StopAdded].Body));
        Assert.Equal((OfficeText, "Pase por la oficina antes de salir."), (byKind[DriverNoticeCodes.Message].Title, byKind[DriverNoticeCodes.Message].Body));
    }

    private static void AssertSpanish(DriverNoticesDto list)
    {
        var byKind = list.Items.ToDictionary(n => n.Kind);
        Assert.Equal((DriverNoticeRules.ManifestDispatchedTitle(TripCode), DriverNoticeRules.ManifestDispatchedBody), (byKind[DriverNoticeCodes.ManifestDispatched].Title, byKind[DriverNoticeCodes.ManifestDispatched].Body));
        Assert.Equal((DriverNoticeRules.StopAddedTitle(TripCode), DriverNoticeRules.StopAddedBody("ORD-7", "Farmacia (Ponce)")), (byKind[DriverNoticeCodes.StopAdded].Title, byKind[DriverNoticeCodes.StopAdded].Body));
        Assert.Equal((OfficeText, "Pase por la oficina antes de salir."), (byKind[DriverNoticeCodes.Message].Title, byKind[DriverNoticeCodes.Message].Body));
    }

    [SqlServerFact]
    public async Task The_driver_reads_his_notices_in_the_language_of_his_request_or_else_in_his_own()
    {
        var w = await fx.NewWorldAsync("Avisos chofer F4", products: 1);
        var (enDriver, enUser) = await DriverWithNoticesAsync(w, "choferen", "en");
        var (esDriver, esUser) = await DriverWithNoticesAsync(w, "chofereses", "es");

        var list = await ListAsync(w, enUser, null);   // su app no manda idioma: el de su usuario (inglés), no el de su ficha ni el de la compañía (español)
        Assert.Equal((3, 3), (list.Unread, list.Items.Count));
        AssertEnglish(list);
        AssertSpanish(await ListAsync(w, enUser, "es"));   // la petición manda (regla 1)
        AssertSpanish(await ListAsync(w, esUser, null));
        AssertEnglish(await ListAsync(w, esUser, "en"));

        // lo guardado sigue en español (no se migra ni se reescribe)
        Assert.Equal(DriverNoticeRules.ManifestDispatchedTitle(TripCode), await w.ScalarAsync<string>($"SELECT Title FROM dbo.DriverNotice WHERE DriverId = {enDriver} AND Kind = N'{DriverNoticeCodes.ManifestDispatched}'"));
        Assert.Equal(DriverNoticeRules.StopAddedBody("ORD-7", "Farmacia (Ponce)"), await w.ScalarAsync<string>($"SELECT Body FROM dbo.DriverNotice WHERE DriverId = {esDriver} AND Kind = N'{DriverNoticeCodes.StopAdded}'"));
    }

    [SqlServerFact]
    public async Task The_push_goes_out_in_each_drivers_language_and_the_office_text_as_written()
    {
        var w = await fx.NewWorldAsync("Push chofer F4", products: 1);
        var (enDriver, enUser) = await DriverWithNoticesAsync(w, "pushen", "en");
        var (esDriver, esUser) = await DriverWithNoticesAsync(w, "pushes", "es");
        foreach (var (user, token) in new[] { (enUser, "tok-en"), (esUser, "tok-es") })
        {
            await using var s = w.Scope(user);
            await s.Get<DriverPushService>().RegisterDeviceAsync(new DriverDeviceRegisterRequest("ANDROID", token, "1.0"), default);
        }

        var push = new CapturingPush();
        await using (var s = w.Scope())   // el trabajo programado: sin nadie conectado (la petición, si la hubiera, no cuenta)
        {
            (s.Tenant.Lang, s.Tenant.LangFromRequest) = ("es", true);
            var svc = new DriverPushService(s.Db, s.Tenant, push, null, s.Get<IMessageLocalizer>(), s.Get<ILanguageResolver>());
            Assert.Equal((6, 0, 0), await svc.DispatchPendingAsync(default));
        }

        var en = push.Sent.Where(p => p.Token == "tok-en").ToList();
        Assert.Equal(new (string, string, string?)[]
        {
            ("tok-en", "New manifest 2026-0042", "A manifest was dispatched to you. Open it in the app and accept it to leave."),
            ("tok-en", "New stop in 2026-0042", "Shipment ORD-7 (Farmacia (Ponce)) was added to your route. Review it in the app."),
            ("tok-en", OfficeText, "Pase por la oficina antes de salir."),
        }, en.ToArray());
        var es = push.Sent.Where(p => p.Token == "tok-es").ToList();
        Assert.Equal(new (string, string, string?)[]
        {
            ("tok-es", DriverNoticeRules.ManifestDispatchedTitle(TripCode), DriverNoticeRules.ManifestDispatchedBody),
            ("tok-es", DriverNoticeRules.StopAddedTitle(TripCode), DriverNoticeRules.StopAddedBody("ORD-7", "Farmacia (Ponce)")),
            ("tok-es", OfficeText, "Pase por la oficina antes de salir."),
        }, es.ToArray());
        Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.DriverNotice WHERE DriverId IN ({enDriver}, {esDriver}) AND PushedAtUtc IS NULL"));
        Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.DriverNotice WHERE DriverId = {enDriver} AND Title LIKE N'New %'"));   // lo guardado no cambia
    }

    // ---------------------------------------------------------------- texto del aviso (puro)

    [Fact]
    public void Only_system_notices_are_translated_and_without_template_the_text_stays()
    {
        var l = new MessageLocalizer();
        Assert.Equal(("New pickup route P-1", "A pickup route was dispatched to you. Open it in the app and accept it to leave."),
            DriverNoticeText.Show(l, DriverNoticeCodes.ManifestDispatched, DriverNoticeRules.PickupDispatchedTitle("P-1"), DriverNoticeRules.PickupDispatchedBody, "en"));
        Assert.Equal(("Stop removed from R-9", "Shipment ORD-1 was removed from your route. You no longer have to handle it."),
            DriverNoticeText.Show(l, DriverNoticeCodes.StopRemoved, DriverNoticeRules.StopRemovedTitle("R-9"), DriverNoticeRules.StopRemovedBody("ORD-1"), "en"));
        Assert.Equal(("Nuevo manifiesto X", (string?)null), DriverNoticeText.Show(l, DriverNoticeCodes.Message, "Nuevo manifiesto X", null, "en"));   // de la oficina
        Assert.Equal(("Algo que nadie tradujo", (string?)null), DriverNoticeText.Show(l, DriverNoticeCodes.StopAdded, "Algo que nadie tradujo", null, "en"));
        Assert.Equal((DriverNoticeRules.StopAddedTitle("R"), (string?)null), DriverNoticeText.Show(null, DriverNoticeCodes.StopAdded, DriverNoticeRules.StopAddedTitle("R"), null, "en"));
        Assert.Equal((DriverNoticeRules.StopAddedTitle("R"), (string?)null), DriverNoticeText.Show(l, DriverNoticeCodes.StopAdded, DriverNoticeRules.StopAddedTitle("R"), null, "es"));
    }

    // ---------------------------------------------------------------- mensajes del escaneo (en memoria)

    /// <summary>El escaneo por pieza con traductor, como lo arma el DI real, en el idioma de la petición.</summary>
    private static ScanActionService Scanner(TripServiceFixture f, string lang)
    {
        var tenant = (TenantContext)f.Get<ITenantContext>();
        tenant.Lang = lang;
        return new ScanActionService(f.Db, tenant, f.Get<StatusService>(), f.Get<OutboundScanService>(), f.Get<ReappearedOrderService>(), f.Get<ReturnOrderService>(), null, f.Get<RouteWriter>(), new MessageLocalizer());
    }

    private static Task<ScanActionResultDto> ScanAsync(ScanActionService svc, string action, string code)
        => svc.ApplyAsync(new ScanActionRequest(action, code, TripServiceFixture.Today), default);

    [Fact]
    public async Task Scan_messages_come_in_english_piece_by_piece_with_an_english_request()
    {
        await using var f = await TripServiceFixture.CreateAsync();
        var trip = await f.SeedTripAsync("2026-0001", TripStatuses.Draft, f.Zone1);
        var order = await f.SeedOrderAsync(OrderStatuses.Submitted, pieces: 2);
        var svc = Scanner(f, "en");

        Assert.Equal("The piece was not found.", (await ScanAsync(svc, ScanActions.Pickup, "NO-EXISTE")).Message);
        var routed = await ScanAsync(svc, ScanActions.Route, TripServiceFixture.PieceNumberOf(order.Id, 1));   // brinca Recogida y Sin asignar: dos estatus
        Assert.Equal(ScanActionOutcomes.Applied, routed.Outcome);
        Assert.Equal("Assigned to route 2026-0001. (skipped 2 status(es))", routed.Message);
        Assert.Equal(trip.PublicId, routed.TripPublicId);
        var dup = await ScanAsync(svc, ScanActions.Route, TripServiceFixture.PieceNumberOf(order.Id, 1));
        Assert.Equal($"Piece {TripServiceFixture.PieceNumberOf(order.Id, 1)} was already scanned with this action.", dup.Message);
    }

    [Fact]
    public async Task Scan_messages_stay_exactly_as_before_in_spanish()
    {
        await using var f = await TripServiceFixture.CreateAsync();
        await f.SeedTripAsync("2026-0001", TripStatuses.Draft, f.Zone1);
        var order = await f.SeedOrderAsync(OrderStatuses.Submitted, pieces: 2);
        var svc = Scanner(f, "es");

        Assert.Equal(ScanActions.PieceNotFoundMessage, (await ScanAsync(svc, ScanActions.Pickup, "NO-EXISTE")).Message);
        Assert.Equal("Asignado a la ruta 2026-0001. (brincó 2 estatus)", (await ScanAsync(svc, ScanActions.Route, TripServiceFixture.PieceNumberOf(order.Id, 1))).Message);
    }

    [Fact]
    public async Task Closing_the_count_answers_in_the_language_of_the_request()
    {
        await using var f = await TripServiceFixture.CreateAsync();
        var order = await f.SeedOrderAsync(OrderStatuses.Submitted, pieces: 3);
        var en = Scanner(f, "en");
        await ScanAsync(en, ScanActions.Pickup, TripServiceFixture.PieceNumberOf(order.Id, 1));
        var missing = $"{TripServiceFixture.PieceNumberOf(order.Id, 2)}, {TripServiceFixture.PieceNumberOf(order.Id, 3)}";

        var asked = await en.CloseCountAsync(new ScanCloseCountRequest(order.PublicId), default);
        Assert.True(asked.NeedsConfirmation);
        Assert.Equal($"You are about to close the count of shipment {order.OrderNumber}. 2 piece(s) were not scanned and will be \"To verify\": {missing}.", asked.Message);

        var es = Scanner(f, "es");
        var askedEs = await es.CloseCountAsync(new ScanCloseCountRequest(order.PublicId), default);
        Assert.Equal($"Va a cerrar el conteo del envío {order.OrderNumber}. No se escanearon 2 pieza(s) y quedarán «Por verificar»: {missing}.", askedEs.Message);

        var closed = await Scanner(f, "en").CloseCountAsync(new ScanCloseCountRequest(order.PublicId, true), default);
        Assert.Equal($"Count closed: shipment {order.OrderNumber} is missing 2 of 3 pieces (\"To verify\").", closed.Message);
        Assert.Equal(new[] { null, PieceMissing.ToVerify, PieceMissing.ToVerify }, (await f.Db.OrderPieces.AsNoTracking().Where(p => p.TransportOrderId == order.Id).OrderBy(p => p.Sequence).ToListAsync()).Select(p => p.MissingStatus).ToArray());
    }
}
