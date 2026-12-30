using System.Reflection;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Routing;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using Teikem.Api.Auth;
using Teikem.Api.Controllers;
using Teikem.Domain.Constants;
using Teikem.Domain.Identity;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Files;
using Teikem.Infrastructure.Localization;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Xunit;
using R = Teikem.Domain.Sales.SalesEditSignatureRules;

namespace Teikem.Tests;

/// <summary>2026-12-30 — reglas puras de editar la orden de otro vendedor: de quién es, qué plantillas traen el permiso, mensajes en los dos idiomas y los endpoints.</summary>
public sealed class SalesEditOthersRulesTests
{
    [Theory]
    [InlineData(9, null, null, true)]
    [InlineData(null, 9, 9, true)]
    [InlineData(9, 7, 9, false)]          // la capturó él
    [InlineData(7, 9, 9, false)]          // es su vendedor
    [InlineData(9, 9, 7, false)]
    [InlineData(null, null, null, false)] // sin persona dueña no es «de otro vendedor»
    public void An_order_is_another_sellers_when_it_has_an_owner_and_it_is_not_me(int? seller, int? created, int? requested, bool others)
        => Assert.Equal(others, SalesOrderOwnershipRules.IsAnotherSellers(seller, created, requested, 7));

    [Fact]
    public void Only_the_office_and_the_administrator_have_the_permission_by_default()
    {
        var def = Assert.Single(PermissionCatalog.All, p => p.Code == PermissionCatalog.SalesEditOthers);
        Assert.Equal(("BILLING", "Editar órdenes de otro vendedor", "Edit other sellers' orders"), (def.Category, def.LabelEs, def.LabelEn));
        Assert.Equal(new[] { "SalesOffice", "TenantAdmin" },
            PermissionCatalog.RoleTemplates.Where(r => r.Value.Contains(PermissionCatalog.SalesEditOthers)).Select(r => r.Key).OrderBy(n => n, StringComparer.Ordinal));
        var set = new HashSet<string> { PermissionCatalog.SalesEditOthers };
        PermissionCatalog.ExpandImplied(set);
        Assert.Contains(PermissionCatalog.SalesView, set);
        Assert.Contains(PermissionCatalog.SalesViewAll, set);   // para editar la de otro vendedor hay que verla: un rol hecho a mano solo con esto no recibe 404
    }

    [Fact]
    public void Messages_codes_and_validity()
    {
        var (forbidden, sign) = (SalesOthersOrderException.Forbidden(), SalesOthersOrderException.SignatureRequired());
        Assert.Equal((403, "sales_edit_others_forbidden", "Solo quien tiene permiso para editar órdenes de otro vendedor puede hacerlo."), (forbidden.StatusCode, forbidden.Code, forbidden.Message));
        Assert.Equal((403, "edit_signature_required", "Firme con su contraseña para editar la orden de otro vendedor."), (sign.StatusCode, sign.Code, sign.Message));
        var en = new MessageLocalizer();
        Assert.Equal("Only someone allowed to edit other sellers' orders can do this.", en.Localize(R.EditOthersForbidden, "en"));
        Assert.Equal("Sign with your password to edit another seller's order.", en.Localize(R.SignatureRequired, "en"));
        var at = new DateTime(2026, 12, 30, 10, 0, 0, DateTimeKind.Utc);
        Assert.Equal(at.AddMinutes(15), R.ExpiresAt(at));
    }

    [Fact]
    public void The_signature_endpoint_needs_the_permission()
    {
        var a = typeof(SalesOrdersController).GetMethod("EditSignature")!;
        Assert.Equal(new[] { RequirePermissionAttribute.Prefix + PermissionCatalog.SalesEditOthers }, a.GetCustomAttributes<RequirePermissionAttribute>().Select(p => p.Policy));
        Assert.Equal("{publicId:guid}/edit-signature", Assert.Single(a.GetCustomAttributes<HttpMethodAttribute>()).Template);
    }
}

/// <summary>
/// 2026-12-30 (pedido de Luis) — editar la orden de otro vendedor contra SQL Server REAL (los tres scripts de producción y el DI real; <see cref="RealOrdersFixture"/>; se
/// omite sin TEIKEM_TEST_SQLSERVER): el vendedor sin sales.viewall recibe 404 en TODA escritura, quien la ve sin sales.editothers 403 con el mensaje exacto y quien lo tiene
/// tiene que firmar (403 edit_signature_required); la firma vale para una orden, una persona y 15 minutos; la bitácora dice quién la cambió firmando; las lecturas que faltaban; y la sección de logistica-db-update.sql. Nunca hay correo.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class SalesEditOthersSqlTests(RealOrdersFixture fx)
{
    private const string Marker = "2026-12-30 — Editar la orden de otro vendedor";
    private const string Password = "Clave-De-La-Oficina-2026";

    /// <summary>Seller = dueño de Draft y Requested; Other = vendedor sin sales.viewall; Viewer = ve todas, sin sales.editothers; Office = con sales.editothers.</summary>
    private sealed record Ctx(RealWorld W, int Seller, int Other, int Viewer, int Office, long Session, Guid Draft, Guid Requested);

    private static async Task GrantAsync(RealWorld w, int userId, params string[] codes)
    {
        foreach (var code in codes)
            await w.ExecAsync($"INSERT dbo.UserPermission (UserId, TenantId, PermissionId) SELECT {userId}, {w.TenantId}, PermissionId FROM dbo.Permission WHERE Code = '{code}'");
    }

    private static readonly string[] SalesPerms = { PermissionCatalog.SalesView, PermissionCatalog.SalesCreate, PermissionCatalog.SalesModify, PermissionCatalog.SalesCancel };

    private static Task OwnAsync(RealWorld w, Guid order, string user, string seller = "NULL")
        => w.ExecAsync($"UPDATE dbo.SalesOrder SET CreatedBy = {user}, RequestedBy = {user}, SellerUserId = {seller} WHERE PublicId = '{order}'");

    private static Task<long> SessionAsync(RealWorld w, int user) => w.ScalarAsync<long>($"""
        INSERT dbo.RefreshToken (UserId, TenantId, TokenHash, ExpiresAtUtc) OUTPUT INSERTED.RefreshTokenId
        VALUES ({user}, {w.TenantId}, N'{Guid.NewGuid():N}', DATEADD(DAY, 30, SYSUTCDATETIME()))
        """);

    private static async Task PasswordAsync(RealWorld w, int user)
    {
        var hash = new PasswordHasher<ApplicationUser>().HashPassword(new ApplicationUser(), Password);
        await w.ExecAsync($"UPDATE dbo.AspNetUsers SET PasswordHash = N'{hash}', LockoutEnabled = 1 WHERE Id = {user}");
    }

    private async Task<Ctx> WorldAsync(string name)
    {
        var w = await fx.NewWorldAsync(name);
        var seller = await w.AddUserAsync("vendedor");
        var other = await w.AddUserAsync("otrovendedor");
        var viewer = await w.AddUserAsync("supervisor");
        var office = await w.AddUserAsync("oficina");
        foreach (var u in new[] { seller, other, viewer, office }) await GrantAsync(w, u, SalesPerms);
        await GrantAsync(w, viewer, PermissionCatalog.SalesViewAll);
        await GrantAsync(w, office, PermissionCatalog.SalesViewAll, PermissionCatalog.SalesEditOthers);
        await PasswordAsync(w, office);
        var draft = (await w.DraftAsync(0, 2m)).PublicId;
        var requested = (await w.OrderAsync((0, 2m))).PublicId;
        await OwnAsync(w, draft, seller.ToString());
        await OwnAsync(w, requested, seller.ToString());
        return new Ctx(w, seller, other, viewer, office, await SessionAsync(w, office), draft, requested);
    }

    private static async Task<T> AsAsync<T>(Ctx c, int user, Func<RealScope, Task<T>> act)
    {
        await using var s = c.W.Scope(user, platformAdmin: false);
        return await act(s);
    }

    private static Task<SalesOrderDto> PatchAsync(Ctx c, int user, Guid order, string notes = "cambio")
        => AsAsync(c, user, s => s.Get<SalesOrderService>().UpdateAsync(order, new SalesOrderRequest(Notes: notes), default));

    private static Task<SalesEditSignatureDto> SignAsync(Ctx c, int user, Guid order, string? password = Password)
        => AsAsync(c, user, s => s.Get<SalesDraftService>().SignEditAsync(order, new SalesEditSignatureRequest(password), c.Session, default));

    /// <summary>Todas las escrituras con que un vendedor o la oficina edita la orden.</summary>
    private static IEnumerable<(string Name, Func<RealScope, Task> Act)> Writes(Guid o)
    {
        var line = new[] { new SalesOrderLineRequest(Guid.NewGuid(), 1m) };
        var session = new SalesOrderSubmitRequest(SalesSubmitAuth.Session);
        yield return ("PATCH", s => s.Get<SalesOrderService>().UpdateAsync(o, new SalesOrderRequest(Notes: "x"), default));
        yield return ("request", s => s.Get<SalesOrderService>().RequestAsync(o, null, default));
        yield return ("submit", s => s.Get<SalesDraftService>().SubmitAsync(o, session, 0, default));
        yield return ("signature", s => s.Get<SalesDraftService>().SetSignatureAsync(o, null, "f.png", "image/png", SalesVendorWorld.Png, default));
        yield return ("signature/remove", s => s.Get<SalesDraftService>().ClearSignatureAsync(o, default));
        yield return ("DELETE", s => s.Get<SalesOrderService>().DeleteDraftAsync(o, default));
        yield return ("cancel", s => s.Get<SalesOrderService>().CancelAsync(o, "x", default));
        yield return ("lines/{l}", s => s.Get<SalesOrderChangeService>().ModifyLineAsync(o, 1, new SalesOrderLineModifyRequest(Quantity: 1m), default));
        yield return ("request-authorization", s => s.Get<SalesAuthorizationService>().RequestAsync(o, null, default));
        yield return ("changes/preview", s => s.Get<SalesOrderChangeService>().PreviewAsync(o, null, default));
        yield return ("changes", s => s.Get<SalesOrderChangeService>().CreateAsync(o, null, default));
        yield return ("changes/withdraw", s => s.Get<SalesOrderChangeService>().WithdrawAsync(o, Guid.NewGuid(), null, default));
        yield return ("change-attachments", s => s.Get<SalesOrderChangeService>().UploadAttachmentAsync(o, "f.png", "image/png", SalesVendorWorld.Png, default));
        yield return ("additions", s => s.Get<SalesOrderChangeService>().CreateAdditionAsync(o, new SalesOrderAdditionRequest(line), default));
        yield return ("confirm-pending", s => s.Get<SalesOrderService>().ConfirmPendingAsync(o, 1, null, default));
        yield return ("discard-pending", s => s.Get<SalesOrderService>().DiscardPendingAsync(o, 1, new SalesPendingDiscardRequest(Reason: "x"), default));
    }

    private static async Task<List<string>> OutcomesAsync(Ctx c, int user, Guid order)
    {
        var list = new List<string>();
        foreach (var (name, act) in Writes(order))
        {
            await using var s = c.W.Scope(user, platformAdmin: false);
            var ex = await Record.ExceptionAsync(() => act(s));
            list.Add($"{name}: {(ex is TeikemException t ? $"{t.StatusCode} {t.Code} {t.Message}" : ex?.ToString() ?? "pasó")}");
        }
        return list;
    }

    private sealed class MemoryStore : IFileStore
    {
        private readonly Dictionary<string, byte[]> _files = new();
        public bool IsConfigured => true;
        public Task<string> SaveAsync(int tenantId, Guid publicId, ReadOnlyMemory<byte> content, CancellationToken ct) { _files[publicId.ToString("N")] = content.ToArray(); return Task.FromResult(publicId.ToString("N")); }
        public Task<byte[]> ReadAsync(int tenantId, string storageKey, CancellationToken ct) => Task.FromResult(_files[storageKey]);
        public Task DeleteAsync(int tenantId, string storageKey, CancellationToken ct) => Task.CompletedTask;
    }

    private static List<string> All(string outcome) => Writes(Guid.Empty).Select(x => $"{x.Name}: {outcome}").ToList();

    [SqlServerFact]
    public async Task Every_write_on_another_sellers_order_is_404_403_or_asks_for_the_signature()
    {
        var c = await WorldAsync("Editar ajena: escrituras");
        var before = await c.W.StateAsync();
        foreach (var order in new[] { c.Draft, c.Requested })
        {
            Assert.Equal(All("404 not_found Orden de venta no encontrada."), await OutcomesAsync(c, c.Other, order));
            Assert.Equal(All("403 sales_edit_others_forbidden Solo quien tiene permiso para editar órdenes de otro vendedor puede hacerlo."), await OutcomesAsync(c, c.Viewer, order));
            Assert.Equal(All("403 edit_signature_required Firme con su contraseña para editar la orden de otro vendedor."), await OutcomesAsync(c, c.Office, order));
        }
        Assert.Equal(before, await c.W.StateAsync());   // no cambió nada
        Assert.Equal(0, await c.W.CountAsync("SalesOrderEditSignature"));
    }

    /// <summary>
    /// 2026-12-30 (captura de la ventana de firma en inglés) — la contraseña mala sale en el idioma de la petición, por la misma tubería del API
    /// (ProblemLocalization.Errors + el diccionario incrustado): en la firma de edición y en «Enviar pedido» con PASSWORD. En español no cambia.
    /// </summary>
    [SqlServerFact]
    public async Task A_wrong_password_is_answered_in_the_language_of_the_request()
    {
        var c = await WorldAsync("Editar ajena: idioma");
        var localizer = new MessageLocalizer();
        var sign = await Assert.ThrowsAsync<ValidationException>(() => SignAsync(c, c.Office, c.Draft, "mala"));
        var own = (await c.W.DraftAsync(0, 2m)).PublicId;   // un borrador de la propia oficina: «Enviar pedido» llega a la contraseña sin pasar por la firma
        await OwnAsync(c.W, own, c.Office.ToString());
        var submit = await Assert.ThrowsAsync<ValidationException>(() => AsAsync(c, c.Office,
            s => s.Get<SalesDraftService>().SubmitAsync(own, new(SalesSubmitAuth.Password, "mala"), c.Session, default)));
        foreach (var ex in new[] { sign, submit })
        {
            Assert.Equal("Contraseña incorrecta.", Assert.Single(Teikem.Api.Middleware.ProblemLocalization.Errors(localizer, ex, "es")!["password"]));
            Assert.Equal("Incorrect password.", Assert.Single(Teikem.Api.Middleware.ProblemLocalization.Errors(localizer, ex, "en")!["password"]));
            Assert.Equal("Incorrect password.", Teikem.Api.Middleware.ProblemLocalization.Title(localizer, ex, "en"));
        }
    }

    [SqlServerFact]
    public async Task The_owner_the_captor_the_platform_and_an_order_without_a_person_go_on_as_before()
    {
        var c = await WorldAsync("Editar ajena: dueño");
        Assert.Equal("mío", (await PatchAsync(c, c.Seller, c.Draft, "mío")).Notes);
        await OwnAsync(c.W, c.Draft, c.Other.ToString(), c.Seller.ToString());   // la capturó otro a nombre del vendedor: los dos son dueños
        await PatchAsync(c, c.Seller, c.Draft, "vendedor");
        await PatchAsync(c, c.Other, c.Draft, "quien la capturó");
        await using (var s = c.W.Scope()) await s.Get<SalesOrderService>().UpdateAsync(c.Draft, new SalesOrderRequest(Notes: "plataforma"), default);

        await OwnAsync(c.W, c.Draft, "NULL");   // la creó un proceso: quien la ve la edita sin firma; quien no la ve, 404 en toda escritura (ronda 2)
        await PatchAsync(c, c.Viewer, c.Draft, "sin dueño");
        Assert.Equal(All("404 not_found Orden de venta no encontrada."), await OutcomesAsync(c, c.Other, c.Draft));
        // una cuenta de servicio (llave de API) tampoco es una persona
        var service = await c.W.AddUserAsync("servicio");
        await c.W.ExecAsync($"UPDATE dbo.AspNetUsers SET UserKindLookupId = (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'UserKind' AND InternalCode = 'SERVICE') WHERE Id = {service}");
        await OwnAsync(c.W, c.Draft, service.ToString());
        await PatchAsync(c, c.Viewer, c.Draft, "de una llave");
        // y la llave edita y solicita como siempre: no hay persona que firme
        await GrantAsync(c.W, service, SalesPerms);
        await OwnAsync(c.W, c.Draft, c.Seller.ToString());
        var sent = await AsAsync(c, service, async s =>
        {
            s.Tenant.IsApiKey = true;
            await s.Get<SalesOrderService>().UpdateAsync(c.Draft, new SalesOrderRequest(Notes: "api"), default);
            return await s.Get<SalesOrderService>().RequestAsync(c.Draft, null, default);
        });
        Assert.Equal(SalesOrderStatuses.Requested, sent.Status);
    }

    [SqlServerFact]
    public async Task The_signature_is_for_one_order_one_person_and_fifteen_minutes()
    {
        var c = await WorldAsync("Editar ajena: firma");
        // quién puede firmar
        Assert.Equal(404, (await Assert.ThrowsAsync<NotFoundException>(() => SignAsync(c, c.Other, c.Draft))).StatusCode);
        Assert.Equal(R.EditOthersForbiddenCode, (await Assert.ThrowsAsync<SalesOthersOrderException>(() => SignAsync(c, c.Viewer, c.Draft))).Code);
        // la contraseña: vacía o equivocada = 400 en password (y el intento cuenta para el bloqueo)
        var empty = await Assert.ThrowsAsync<ValidationException>(() => SignAsync(c, c.Office, c.Draft, null));
        Assert.Equal((400, R.SignatureRequired), (empty.StatusCode, empty.Errors!["password"][0]));
        var wrong = await Assert.ThrowsAsync<ValidationException>(() => SignAsync(c, c.Office, c.Draft, "equivocada"));
        Assert.Equal((400, "Contraseña incorrecta."), (wrong.StatusCode, wrong.Errors!["password"][0]));
        Assert.Equal(1, await c.W.ScalarAsync<int>($"SELECT AccessFailedCount FROM dbo.AspNetUsers WHERE Id = {c.Office}"));
        Assert.Equal(0, await c.W.CountAsync("SalesOrderEditSignature"));

        var before = await AsAsync(c, c.Office, s => s.Get<SalesOrderService>().GetVisibleAsync(c.Draft, default));
        Assert.Equal((true, true, (DateTime?)null), (before.IsOtherSellersOrder, before.CanEditOthers, before.EditSignatureValidUntilUtc));
        var signed = await SignAsync(c, c.Office, c.Draft);
        Assert.InRange(signed.ExpiresAtUtc, DateTime.UtcNow.AddMinutes(14), DateTime.UtcNow.AddMinutes(15).AddSeconds(5));
        var after = await AsAsync(c, c.Office, s => s.Get<SalesOrderService>().GetVisibleAsync(c.Draft, default));
        Assert.True(after.EditSignatureValidUntilUtc > DateTime.UtcNow.AddMinutes(14));
        Assert.Equal(DateTimeKind.Utc, after.EditSignatureValidUntilUtc!.Value.Kind);

        // edita, y solo cambiando las líneas también queda en la bitácora quién firmó
        Assert.Equal("por la oficina", (await PatchAsync(c, c.Office, c.Draft, "por la oficina")).Notes);
        await AsAsync(c, c.Office, s => s.Get<SalesOrderService>().UpdateAsync(c.Draft, new SalesOrderRequest(Lines: new[] { new SalesOrderLineRequest(c.W.Products[0].PublicId, 2m) }), default));
        const string audits = "SELECT COUNT(*) FROM dbo.AuditLog a JOIN dbo.LookupCode l ON l.LookupCodeId = a.EntityTypeLookupId WHERE ";
        Assert.Equal(2, await c.W.ScalarAsync<int>($"{audits} a.UserId = {c.Office} AND l.InternalCode = N'SALES_ORDER' AND JSON_VALUE(a.ChangesJson, '$.\"$reason\"') = N'{R.AuditNote("oficina")}'"));
        Assert.Equal(1, await c.W.ScalarAsync<int>($"{audits} a.UserId = {c.Office} AND l.InternalCode = N'{R.EntityType}'"));
        Assert.Equal(1, await c.W.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.SecurityEvent WHERE UserId = {c.Office} AND DetailJson LIKE N'%sales_edit_signature%'"));

        // no vale para otra orden ni para otra persona
        var another = (await c.W.DraftAsync(0, 1m, c.Seller)).PublicId;
        Assert.Equal(R.SignatureRequiredCode, (await Assert.ThrowsAsync<SalesOthersOrderException>(() => PatchAsync(c, c.Office, another))).Code);
        var colleague = await c.W.AddUserAsync("oficina2");
        await GrantAsync(c.W, colleague, SalesPerms.Append(PermissionCatalog.SalesViewAll).Append(PermissionCatalog.SalesEditOthers).ToArray());
        Assert.Equal(R.SignatureRequiredCode, (await Assert.ThrowsAsync<SalesOthersOrderException>(() => PatchAsync(c, colleague, c.Draft))).Code);
        // ni vencida
        await c.W.ExecAsync($"UPDATE dbo.SalesOrderEditSignature SET SignedAtUtc = DATEADD(MINUTE, -16, SYSUTCDATETIME()), ExpiresAtUtc = DATEADD(MINUTE, -1, SYSUTCDATETIME()) WHERE TenantId = {c.W.TenantId}");
        Assert.Equal(R.SignatureRequiredCode, (await Assert.ThrowsAsync<SalesOthersOrderException>(() => PatchAsync(c, c.Office, c.Draft))).Code);
    }

    [SqlServerFact]
    public async Task Signed_the_office_modifies_cancels_and_deletes()
    {
        var c = await WorldAsync("Editar ajena: firmada");
        await SignAsync(c, c.Office, c.Requested);
        var order = await c.W.GetAsync(c.Requested);
        var change = await AsAsync(c, c.Office, s => s.Get<SalesOrderChangeService>().CreateAsync(c.Requested, RealOrdersKit.Req(ops: RealOrdersKit.Qty(order.Lines[0].Id, 1m)), default));
        Assert.Equal(SalesOrderChangeStatuses.Applied, change.Item.Status);
        var add = await AsAsync(c, c.Office, s => s.Get<SalesOrderChangeService>().CreateAdditionAsync(c.Requested, new SalesOrderAdditionRequest(
            new[] { new SalesOrderLineRequest(c.W.Products[1].PublicId, 1m) }, null, RealOrdersKit.AuthorizedBy, "Compras", AuthorizationChannel: SalesChangeChannels.Phone, Reason: RealOrdersKit.Reason), default));
        Assert.NotNull(add.Item.AdditionPublicId);
        Assert.True(await c.W.ScalarAsync<int>($"""
            SELECT COUNT(*) FROM dbo.AuditLog a JOIN dbo.LookupCode l ON l.LookupCodeId = a.EntityTypeLookupId
            WHERE a.UserId = {c.Office} AND l.InternalCode = N'SALES_ORDER_CHANGE' AND a.ChangesJson LIKE N'%firmando con su contrase%'
            """) >= 2);

        // un borrador vacío se borra con sus firmas; uno con productos se cancela
        var empty = await c.W.ScopedAsync(s => s.Get<SalesOrderService>().CreateAsync(new SalesOrderRequest(c.W.WarehousePublicId, c.W.ClientPublicId, Step: "CLIENT"), default));
        await OwnAsync(c.W, empty.PublicId, c.Seller.ToString());
        await SignAsync(c, c.Office, empty.PublicId);
        await AsAsync(c, c.Office, async s => { await s.Get<SalesOrderService>().DeleteDraftAsync(empty.PublicId, default); return 0; });
        Assert.Equal(0, await c.W.CountAsync("SalesOrder", $"PublicId = '{empty.PublicId}'"));
        await SignAsync(c, c.Office, c.Draft);
        Assert.Equal(SalesOrderStatuses.Cancelled, (await AsAsync(c, c.Office, s => s.Get<SalesOrderService>().CancelAsync(c.Draft, "ya no", default))).Status);
    }

    [SqlServerFact]
    public async Task Requesting_another_sellers_order_needs_the_signature_and_nothing_else()
    {
        var c = await WorldAsync("Editar ajena: solicitar");
        await PasswordAsync(c.W, c.Seller);
        // el dueño solicita como siempre, sin firma ni contraseña
        var mine = await AsAsync(c, c.Seller, s => s.Get<SalesOrderService>().RequestAsync(c.Draft, null, default));
        Assert.Equal((SalesOrderStatuses.Requested, (string?)null, false), (mine.Status, mine.Terms!.SubmittedWithAuth, mine.IsOtherSellersOrder));
        // la oficina: firma y luego solicita, o envía con su confirmación de siempre
        foreach (var submit in new[] { false, true })
        {
            var theirs = (await c.W.DraftAsync(0, 1m)).PublicId;
            await OwnAsync(c.W, theirs, c.Seller.ToString());
            Task<SalesOrderDto> Send() => AsAsync(c, c.Office, s => submit
                ? s.Get<SalesDraftService>().SubmitAsync(theirs, new(SalesSubmitAuth.Password, Password), c.Session, default)
                : s.Get<SalesOrderService>().RequestAsync(theirs, null, default));
            Assert.Equal(R.SignatureRequiredCode, (await Assert.ThrowsAsync<SalesOthersOrderException>(Send)).Code);
            await SignAsync(c, c.Office, theirs);
            Assert.Equal(SalesOrderStatuses.Requested, (await Send()).Status);
        }
    }

    [SqlServerFact]
    public async Task The_reads_that_were_missing_answer_404_and_the_device_only_gets_the_visible_orders()
    {
        var c = await WorldAsync("Editar ajena: lecturas");
        var order = await c.W.GetAsync(c.Requested);
        var change = await c.W.ModifyAsync(c.Requested, RealOrdersKit.Req(ops: RealOrdersKit.Qty(order.Lines[0].Id, 1m)));
        var reads = new (string Name, Func<RealScope, Task> Act)[]
        {
            ("edit-options", s => s.Get<SalesOrderChangeService>().EditOptionsAsync(c.Requested, default)),
            ("changes", s => s.Get<SalesOrderChangeService>().ListAsync(c.Requested, default)),
            ("changes/{c}", s => s.Get<SalesOrderChangeService>().GetAsync(c.Requested, change.Item.PublicId, default)),
            ("own-options", s => s.Get<SalesOrderService>().OwnOptionsAsync(c.Requested, default)),
        };
        foreach (var (name, act) in reads)
        {
            var ex = await Record.ExceptionAsync(() => AsAsync(c, c.Other, async s => { await act(s); return 0; }));
            Assert.True(ex is NotFoundException { Message: "Orden de venta no encontrada." }, $"{name}: {ex}");
            foreach (var user in new[] { c.Seller, c.Viewer }) await AsAsync(c, user, async s => { await act(s); return 0; });
        }

        async Task<List<Guid>> Sync(int user, DateTime? since = null)
            => (await AsAsync(c, user, s => s.Get<SyncService>().SalesOrdersAsync(new SyncQuery(Since: since), default))).Items.Select(i => i.PublicId).ToList();
        Assert.Empty(await Sync(c.Other));
        Assert.Empty(await Sync(c.Other, DateTime.UtcNow.AddMinutes(-10)));
        Assert.Equal(new[] { c.Requested }, await Sync(c.Seller));
        Assert.Equal(new[] { c.Requested }, await Sync(c.Viewer));
    }

    [SqlServerFact]
    public async Task Edit_others_alone_is_enough_to_see_the_order_and_web_submit_asks_for_nothing_but_the_signature()
    {
        var c = await WorldAsync("Editar ajena: solo editothers");
        var clerk = await c.W.AddUserAsync("oficinista");
        await GrantAsync(c.W, clerk, PermissionCatalog.SalesCreate, PermissionCatalog.SalesEditOthers);
        Assert.True((await AsAsync(c, clerk, s => s.Get<SalesOrderService>().GetVisibleAsync(c.Draft, default))).CanEditOthers);
        Task<SalesOrderDto> Web(int user, string method = "web") => AsAsync(c, user, s => s.Get<SalesDraftService>().SubmitAsync(c.Draft, new(method), 0, default));
        Assert.Equal(R.SignatureRequiredCode, (await Assert.ThrowsAsync<SalesOthersOrderException>(() => Web(clerk))).Code);
        // el dueño, desde la web: sin contraseña ni verificación; queda igual que con /request
        var sent = await Web(c.Seller);
        Assert.Equal((SalesOrderStatuses.Requested, (string?)null), (sent.Status, sent.Terms!.SubmittedWithAuth));
        Assert.Equal(0, await c.W.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.SecurityEvent WHERE UserId = {c.Seller} AND DetailJson LIKE N'%sales_submit%'"));
        // WEB solo existe en /submit: la subida sin conexión no lo acepta
        var push = await Assert.ThrowsAsync<ValidationException>(() => AsAsync(c, c.Seller, s => s.Get<SalesOfflinePushService>().PushAsync(new SalesOfflinePushRequest(SalesOfflineModes.Submit,
            new SalesOfflineAuthRequest("WEB"), new[] { new SalesOfflineOrderRequest(Guid.NewGuid(), 1) }), 0, default)));
        Assert.Equal(SalesOrderExtraRules.SubmitAuthInvalid, push.Errors!["authMethod"][0]);
    }

    [SqlServerFact]
    public async Task Files_contacts_custom_fields_and_history_of_the_order_follow_the_same_rule()
    {
        var c = await WorldAsync("Editar ajena: archivos");
        const string type = SalesCodes.EntityType;
        var store = new MemoryStore();
        StoredFileService Files(RealScope s) => ActivatorUtilities.CreateInstance<StoredFileService>(s.Get<IServiceProvider>(), store);   // el de verdad, con un almacén en memoria
        var id = await c.W.ScalarAsync<int>($"SELECT SalesOrderId FROM dbo.SalesOrder WHERE PublicId = '{c.Draft}'");
        var file = (await AsAsync(c, c.Seller, s => Files(s).AttachAsync(type, id, "SIGNATURE", "f.png", "image/png", SalesVendorWorld.Png, default))).PublicId;
        Task Read(int user) => AsAsync(c, user, s => Files(s).GetContentAsync(file, default));
        Task Remove(int user) => AsAsync(c, user, async s => { await Files(s).RemoveAsync(file, default); return 0; });
        Task Attach(int user) => AsAsync(c, user, s => Files(s).AttachAsync(type, id, "DOCUMENT", "x.png", "image/png", SalesVendorWorld.Png, default));
        Task Contact(int user) => AsAsync(c, user, s => s.Get<ContactPointService>().AddAsync(type, id, new ContactPointUpsertRequest("PHONE", "7875551234", null, null, false), default));
        Task Fields(int user) => AsAsync(c, user, s => s.Get<CustomFieldService>().SetValuesAsync(type, id, new Dictionary<string, object?>(), default));

        // quien no ve la orden: 404 en todo (el archivo «no existe»)
        Assert.StartsWith("Archivo", (await Assert.ThrowsAsync<NotFoundException>(() => Read(c.Other))).Message, StringComparison.Ordinal);
        await Assert.ThrowsAsync<NotFoundException>(() => Remove(c.Other));
        foreach (var act in new Func<int, Task>[] { Attach, Contact, Fields }) await Assert.ThrowsAsync<NotFoundException>(() => act(c.Other));
        await Assert.ThrowsAsync<NotFoundException>(() => AsAsync(c, c.Other, s => Files(s).ListAsync(type, id, default)));
        await Assert.ThrowsAsync<NotFoundException>(() => AsAsync(c, c.Other, s => s.Get<ContactPointService>().GetForOwnerAsync(type, id, false, default)));
        await Assert.ThrowsAsync<NotFoundException>(() => AsAsync(c, c.Other, s => s.Get<CustomFieldService>().GetValuesAsync(type, id, default)));
        await Assert.ThrowsAsync<NotFoundException>(() => AsAsync(c, c.Other, s => s.Get<StatusService>().GetHistoryAsync(type, id, default)));
        // quien la ve la lee, pero no la cambia; con el permiso, firmando
        await Read(c.Viewer);
        Assert.NotEmpty(await AsAsync(c, c.Viewer, s => s.Get<StatusService>().GetHistoryAsync(type, id, default)));
        foreach (var act in new Func<int, Task>[] { Attach, Contact, Fields, Remove })
        {
            Assert.Equal(R.EditOthersForbiddenCode, (await Assert.ThrowsAsync<SalesOthersOrderException>(() => act(c.Viewer))).Code);
            Assert.Equal(R.SignatureRequiredCode, (await Assert.ThrowsAsync<SalesOthersOrderException>(() => act(c.Office))).Code);
        }
        await c.W.SignedByAsync(c.Draft, c.Office);
        await Attach(c.Office);
        await Remove(c.Office);
        await Attach(c.Seller);   // el dueño, como siempre
    }

    [SqlServerFact]
    public async Task Rejecting_a_prospect_and_approving_a_change_do_not_ask_for_the_signature()
    {
        var c = await WorldAsync("Editar ajena: flujos ajenos");
        // aprobar la modificación del vendedor (sales.modify.approve) no es editar la orden
        await c.W.ExecAsync($"UPDATE dbo.Tenant SET SalesChangeApprovalMode = N'ALWAYS' WHERE TenantId = {c.W.TenantId}");
        var order = await c.W.GetAsync(c.Requested);
        var change = await AsAsync(c, c.Seller, s => s.Get<SalesOrderChangeService>().CreateAsync(c.Requested, RealOrdersKit.Req(ops: RealOrdersKit.Qty(order.Lines[0].Id, 1m)), default));
        await GrantAsync(c.W, c.Viewer, PermissionCatalog.SalesModifyApprove, PermissionCatalog.ClientsRead);
        var approved = await AsAsync(c, c.Viewer, s => s.Get<SalesOrderChangeService>().ApproveAsync(c.Requested, change.Item.PublicId, null, default));
        Assert.Equal(SalesOrderChangeStatuses.Applied, approved.Item.Status);

        // rechazar al prospecto cancela sus órdenes abiertas
        await c.W.ExecAsync($"UPDATE dbo.Client SET StatusCodeId = (SELECT StatusCodeId FROM dbo.StatusCode WHERE Entity = N'{StatusDomains.ClientStatus}' AND InternalCode = N'{ClientStatuses.Prospect}') WHERE ClientId = {c.W.ClientId}");
        await AsAsync(c, c.Viewer, s => s.Get<ClientProspectService>().RejectAsync(c.W.ClientPublicId, new ClientRejectRequest("No cumple"), default));
        Assert.Equal((SalesOrderStatuses.Cancelled, SalesOrderStatuses.Cancelled), ((await c.W.GetAsync(c.Draft)).Status, (await c.W.GetAsync(c.Requested)).Status));
    }

    // ---------------------------------------------------------------- la sección

    [SqlServerFact]
    public async Task The_section_runs_twice_and_gives_the_permission_to_the_office_and_the_administrator()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección de sales.editothers en logistica-db-update.sql.");
        var section = SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal));
        Assert.DoesNotContain("DELETE", section, StringComparison.OrdinalIgnoreCase);
        var batches = Regex.Split(section, @"^\s*GO\s*$", RegexOptions.Multiline).Select(b => b.Trim())
            .Where(b => Regex.Replace(b, @"/\*.*?\*/", string.Empty, RegexOptions.Singleline).Trim().Length > 0).ToList();

        var w = await fx.NewWorldAsync("Editar ajena: sección", products: 0);
        await w.ExecAsync($"""
            INSERT dbo.Role (TenantId, Name, IsSystem, IsActive) VALUES
                ({w.TenantId}, N'Sales', 0, 1), ({w.TenantId}, N'SalesOffice', 0, 1), ({w.TenantId}, N'SalesSupervisor', 0, 1), ({w.TenantId}, N'WarehouseOperator', 0, 1),
                ({w.TenantId}, N'TenantAdmin', 0, 1);
            DELETE dbo.AppliedMigration WHERE Code = 'D20261230_SALES_EDITOTHERS';
            """);
        const string shape = """
            SELECT CONCAT((SELECT COUNT(*) FROM dbo.RolePermission), '|', (SELECT COUNT(*) FROM dbo.Permission), '|', (SELECT COUNT(*) FROM dbo.LookupCode), '|',
                (SELECT COUNT(*) FROM sys.columns WHERE object_id = OBJECT_ID('dbo.SalesOrderEditSignature')), '|', (SELECT COUNT(*) FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.SalesOrderEditSignature')))
            """;
        var shapes = new List<string>();
        await using (var con = new SqlConnection(w.ConnectionString))
        {
            await con.OpenAsync();
            foreach (var _ in new[] { 1, 2 })
            {
                foreach (var batch in batches)
                {
                    await using var cmd = con.CreateCommand();
                    cmd.CommandText = batch;
                    await cmd.ExecuteNonQueryAsync();
                }
                shapes.Add(await w.ScalarAsync<string>(shape));
            }
        }
        Assert.Equal(shapes[0], shapes[1]);   // la segunda corrida no agrega nada
        Task<string> Roles(string tenant) => w.ScalarAsync<string>($"""
            SELECT STRING_AGG(r.Name, ',') WITHIN GROUP (ORDER BY r.Name) FROM dbo.RolePermission rp JOIN dbo.Role r ON r.RoleId = rp.RoleId
            JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId WHERE p.Code = '{PermissionCatalog.SalesEditOthers}' AND r.TenantId {tenant}
            """);
        Assert.Equal("SalesOffice,TenantAdmin", await Roles($"= {w.TenantId}"));
        Assert.Equal("SalesOffice,TenantAdmin", await Roles("IS NULL"));
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.LookupCode WHERE Entity = N'EntityType' AND InternalCode = N'{R.EntityType}'"));
    }
}
