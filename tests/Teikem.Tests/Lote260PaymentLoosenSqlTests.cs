using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Xunit;
using L = Teikem.Domain.Sales.SalesPaymentLoosenRules;

namespace Teikem.Tests;

/// <summary>
/// Lote 260 — «la forma de pago de una orden de venta no puede ser más flexible que la del perfil del cliente» contra SQL Server REAL (los tres scripts de producción y el DI
/// real; <see cref="RealOrdersFixture"/>; se omite sin TEIKEM_TEST_SQLSERVER): la sección del lote (dos corridas, columna y permiso propagado SOLO a SalesSupervisor y
/// TenantAdmin), el vendedor sin permiso no afloja (403 con la explicación) pero sí endurece, el supervisor con permiso afloja con motivo (sin motivo 400), aplicado al
/// crear y editar el borrador, al solicitar (la forma que no cambió no se rechaza; la orden vieja tampoco) y en la modificación de órdenes, el catálogo con la lista corta y
/// la completa, la bitácora con el comentario y la fuga entre compañías.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class Lote260PaymentLoosenSqlTests(RealOrdersFixture fx)
{
    private const string Marker = "Lote 260: La forma de pago de una orden de venta";
    private const string Why = "Cliente de 10 años, siempre paga a tiempo";

    // ---------------------------------------------------------------- ayudantes

    private static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección del Lote 260 en logistica-db-update.sql.");
        return SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal));
    }

    private static List<string> Batches(string section)
        => Regex.Split(section, @"^\s*GO\s*$", RegexOptions.Multiline).Select(b => b.Trim())
            .Where(b => Regex.Replace(b, @"/\*.*?\*/", string.Empty, RegexOptions.Singleline).Trim().Length > 0).ToList();

    /// <summary>Una persona de la compañía (membresía ACTIVE) con un rol propio que solo tiene los permisos dados.</summary>
    private static async Task<int> UserAsync(RealWorld w, string name, params string[] permissions)
    {
        var userId = await w.AddUserAsync(name);
        var codes = string.Join(", ", permissions.Select(p => $"N'{p}'"));
        await w.ExecAsync($"""
            INSERT dbo.UserTenant (UserId, TenantId, IsDefault, StatusCodeId, MfaRequired)
            SELECT {userId}, {w.TenantId}, 1, s.StatusCodeId, 0 FROM dbo.StatusCode s WHERE s.Entity = N'{StatusDomains.MembershipStatus}' AND s.InternalCode = N'{MembershipStatuses.Active}';
            DECLARE @role INT;
            INSERT dbo.Role (TenantId, Name, IsActive, IsSystem) VALUES ({w.TenantId}, N'Rol {name}', 1, 0);
            SET @role = SCOPE_IDENTITY();
            INSERT dbo.RolePermission (RoleId, PermissionId) SELECT @role, PermissionId FROM dbo.Permission WHERE Code IN ({codes});
            INSERT dbo.UserRole (UserId, RoleId, TenantId) VALUES ({userId}, @role, {w.TenantId});
            """);
        return userId;
    }

    private static Task<int> SellerAsync(RealWorld w) => UserAsync(w, "vendedor", PermissionCatalog.SalesView, PermissionCatalog.SalesCreate, PermissionCatalog.SalesModify);
    private static Task<int> SupervisorAsync(RealWorld w) => UserAsync(w, "supervisora", PermissionCatalog.SalesView, PermissionCatalog.SalesCreate, PermissionCatalog.SalesModify,
        PermissionCatalog.SalesPaymentLoosen, PermissionCatalog.SalesViewAll, PermissionCatalog.SalesEditOthers);   // 2026-12-30: cambia las órdenes del vendedor (firmándolas)

    private static async Task<T> As<T>(RealWorld w, int user, Func<RealScope, Task<T>> f)
    {
        await using var s = w.Scope(user, platformAdmin: false);
        return await f(s);
    }

    private static Task<SalesOrderDto> Patch(RealWorld w, int user, Guid order, SalesOrderRequest req) => As(w, user, s => s.Get<SalesOrderService>().UpdateAsync(order, req, default));

    private static Task SetClientTermAsync(RealWorld w, string? term) => w.ExecAsync(term is null
        ? $"UPDATE dbo.Client SET PaymentTermLookupId = NULL WHERE ClientId = {w.ClientId}"
        : $"UPDATE dbo.Client SET PaymentTermLookupId = (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = N'PaymentTerm' AND InternalCode = N'{term}') WHERE ClientId = {w.ClientId}");

    private static Task<SalesOrderDto> DraftAs(RealWorld w, int user, SalesOrderRequest? extra = null) => As(w, user, s => s.Get<SalesOrderService>().CreateAsync(
        (extra ?? new SalesOrderRequest()) with
        {
            WarehousePublicId = w.WarehousePublicId, ClientPublicId = w.ClientPublicId, ConsigneePublicId = w.ConsigneePublicId, DeliveryMode = SalesDeliveryModes.Delivery,
            Lines = new[] { new SalesOrderLineRequest(w.Products[0].PublicId, 1m) },
        }, default));

    private static Task<string?> NoteInDbAsync(RealWorld w, Guid order) => w.ScalarAsync<string?>($"SELECT PaymentChangeNote FROM dbo.SalesOrder WHERE PublicId = '{order}'");

    /// <summary>Cuántas entradas de la bitácora de la orden llevan ese motivo ($reason; el JSON escapa los acentos, así que se lee y se compara ya decodificado).</summary>
    private static async Task<int> AuditWithCommentAsync(RealWorld w, Guid order, string comment)
    {
        var found = 0;
        await using var c = new SqlConnection(w.ConnectionString);
        await c.OpenAsync();
        await using var cmd = c.CreateCommand();
        cmd.CommandText = $"""
            SELECT a.ChangesJson FROM dbo.AuditLog a JOIN dbo.LookupCode l ON l.LookupCodeId = a.EntityTypeLookupId
            WHERE l.InternalCode = N'{SalesCodes.EntityType}' AND a.TenantId = {w.TenantId}
              AND a.EntityId = (SELECT SalesOrderId FROM dbo.SalesOrder WHERE PublicId = '{order}') AND a.ChangesJson LIKE N'%$reason%'
            """;
        await using var rd = await cmd.ExecuteReaderAsync();
        while (await rd.ReadAsync())
        {
            using var doc = System.Text.Json.JsonDocument.Parse(rd.GetString(0));
            if (doc.RootElement.TryGetProperty("$reason", out var r) && r.GetString() == comment) found++;
        }
        return found;
    }

    // ---------------------------------------------------------------- la sección y el permiso

    [SqlServerFact]
    public async Task The_section_runs_twice_without_changes_and_propagates_the_permission_only_to_supervisor_and_admin()
    {
        var a = await fx.NewWorldAsync("L260 sección A", products: 1);
        var b = await fx.NewWorldAsync("L260 sección B", products: 1);
        foreach (var t in new[] { a.TenantId, b.TenantId })
            await a.ExecAsync($"""
                INSERT dbo.Role (TenantId, Name, IsSystem, IsActive) VALUES
                    ({t}, N'TenantAdmin', 0, 1), ({t}, N'SalesSupervisor', 0, {(t == a.TenantId ? 1 : 0)}), ({t}, N'Sales', 0, 1), ({t}, N'SalesOffice', 0, 1), ({t}, N'Gerente', 0, 1);
                """);   // en B el supervisor está dado de baja: no recibe nada
        await a.ExecAsync("""
            DELETE rp FROM dbo.RolePermission rp JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId JOIN dbo.Role r ON r.RoleId = rp.RoleId
            WHERE p.Code = 'sales.payment.loosen' AND r.TenantId IS NOT NULL;
            DELETE dbo.AppliedMigration WHERE Code = 'L260_PAYMENT_LOOSEN_PERM';
            """);
        var before = await a.ScalarAsync<int>("SELECT (SELECT COUNT(*) FROM dbo.Permission) + (SELECT COUNT(*) FROM sys.columns WHERE object_id = OBJECT_ID('dbo.SalesOrder'))");
        int afterFirst = 0;
        await using (var c = new SqlConnection(a.ConnectionString))
        {
            await c.OpenAsync();
            foreach (var run in new[] { 1, 2 })
            {
                foreach (var batch in Batches(Section()))
                {
                    await using var cmd = c.CreateCommand();
                    cmd.CommandText = batch;
                    await cmd.ExecuteNonQueryAsync();
                }
                var count = await a.ScalarAsync<int>("SELECT COUNT(*) FROM dbo.RolePermission rp JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId WHERE p.Code = 'sales.payment.loosen'");
                if (run == 1) afterFirst = count;
                else Assert.Equal(afterFirst, count);   // la segunda corrida no agrega nada
            }
        }
        Assert.Equal(before, await a.ScalarAsync<int>("SELECT (SELECT COUNT(*) FROM dbo.Permission) + (SELECT COUNT(*) FROM sys.columns WHERE object_id = OBJECT_ID('dbo.SalesOrder'))"));
        Assert.Equal(300, await a.ScalarAsync<int>("SELECT CHARACTER_MAXIMUM_LENGTH FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'SalesOrder' AND COLUMN_NAME = 'PaymentChangeNote'"));
        Assert.Equal("YES", await a.ScalarAsync<string>("SELECT IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'SalesOrder' AND COLUMN_NAME = 'PaymentChangeNote'"));
        Assert.Equal("BILLING", await a.ScalarAsync<string>("""
            SELECT l.InternalCode FROM dbo.Permission p JOIN dbo.LookupCode l ON l.LookupCodeId = p.CategoryLookupId WHERE p.Code = 'sales.payment.loosen'
            """));

        async Task<string[]> With(int? tenant)
        {
            var names = new List<string>();
            await using var c = new SqlConnection(a.ConnectionString);
            await c.OpenAsync();
            await using var cmd = c.CreateCommand();
            cmd.CommandText = $"""
                SELECT r.Name + CASE WHEN r.IsActive = 1 THEN '' ELSE ' (inactivo)' END FROM dbo.RolePermission rp JOIN dbo.Role r ON r.RoleId = rp.RoleId
                JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId
                WHERE p.Code = 'sales.payment.loosen' AND {(tenant is int t ? $"r.TenantId = {t}" : "r.TenantId IS NULL")}
                """;
            await using var rd = await cmd.ExecuteReaderAsync();
            while (await rd.ReadAsync()) names.Add(rd.GetString(0));
            return names.OrderBy(x => x, StringComparer.Ordinal).ToArray();
        }
        Assert.Equal(new[] { "SalesSupervisor", "TenantAdmin" }, await With(a.TenantId));
        Assert.Equal(new[] { "TenantAdmin" }, await With(b.TenantId));
        Assert.Equal(new[] { "SalesSupervisor", "TenantAdmin" }, await With(null));   // las plantillas (sembrador y sección)
    }

    // ---------------------------------------------------------------- el borrador

    [SqlServerFact]
    public async Task A_seller_cannot_loosen_but_can_harden_and_the_supervisor_loosens_with_a_reason()
    {
        var w = await fx.NewWorldAsync("L260 borrador", products: 1);
        await SetClientTermAsync(w, "NET30");
        var seller = await SellerAsync(w);
        var boss = await SupervisorAsync(w);

        var d = await DraftAs(w, seller);   // prellenada con la del cliente: no afloja
        Assert.Equal((SalesPaymentMethods.Credit, "NET30", false, false), (d.Terms!.PaymentMethod, d.Terms.PaymentTerm, d.Terms.PaymentChanged, d.Terms.PaymentLoosened));

        // más flexible sin permiso: 403 con el mensaje estándar y la explicación en errors.paymentMethod; no se guarda nada
        var denied = await Assert.ThrowsAsync<ForbiddenException>(() => Patch(w, seller, d.PublicId, new SalesOrderRequest(PaymentMethod: "CREDIT", PaymentTerm: "NET45")));
        Assert.Equal((403, "Falta el permiso 'sales.payment.loosen'."), (denied.StatusCode, denied.Message));
        Assert.Equal("La forma de pago Crédito (45 días) es distinta de la del cliente (30 días): solo quien tiene el permiso «Cambiar términos de pago» (sales.payment.loosen) puede cambiarla, con un motivo.",
            Assert.Single(denied.Errors!["paymentMethod"]));
        Assert.Equal("NET30", (await w.GetAsync(d.PublicId)).Terms!.PaymentTerm);
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.SecurityEvent WHERE TenantId = {w.TenantId} AND DetailJson LIKE '%sales.payment.loosen%'"));
        foreach (var special in new[] { new SalesOrderRequest(PaymentMethod: "CREDIT", PaymentTerm: "PK_BY_REP"), new SalesOrderRequest(PaymentMethod: "CONSIGNMENT") })
            await Assert.ThrowsAsync<ForbiddenException>(() => Patch(w, seller, d.PublicId, special));

        // Lote 271: sin el permiso tampoco una MÁS ESTRICTA (antes sí): la forma queda bloqueada a la del cliente; la misma del cliente sí
        await Assert.ThrowsAsync<ForbiddenException>(() => Patch(w, seller, d.PublicId, new SalesOrderRequest(PaymentMethod: "CREDIT", PaymentTerm: "NET15")));
        await Assert.ThrowsAsync<ForbiddenException>(() => Patch(w, seller, d.PublicId, new SalesOrderRequest(PaymentMethod: "COD_CASH", PaymentTerm: "")));
        var same = await Patch(w, seller, d.PublicId, new SalesOrderRequest(PaymentMethod: "CREDIT", PaymentTerm: "NET30"));
        Assert.Equal(("NET30", false, false), (same.Terms!.PaymentTerm, same.Terms.PaymentChanged, same.Terms.PaymentLoosened));

        await w.SignedByAsync(d.PublicId, boss);   // 2026-12-30: la orden es del vendedor
        // el supervisor: sin motivo 400 en paymentChangeNote; con motivo sí, queda en la orden, en el DTO, en la lista y en la bitácora
        var noNote = await Assert.ThrowsAsync<ValidationException>(() => Patch(w, boss, d.PublicId, new SalesOrderRequest(PaymentMethod: "CREDIT", PaymentTerm: "NET60", PaymentChangeNote: "  ")));
        Assert.Equal(("Indique el motivo de la forma de pago distinta de la del cliente.", 400), (noNote.Message, noNote.StatusCode));
        Assert.True(noNote.Errors!.ContainsKey("paymentChangeNote"));
        var tooLong = await Assert.ThrowsAsync<ValidationException>(() => Patch(w, boss, d.PublicId, new SalesOrderRequest(PaymentMethod: "CREDIT", PaymentTerm: "NET60", PaymentChangeNote: new string('x', 301))));
        Assert.Equal(L.NoteTooLong, tooLong.Message);
        var loose = await Patch(w, boss, d.PublicId, new SalesOrderRequest(PaymentMethod: "CREDIT", PaymentTerm: "NET60", PaymentChangeNote: "  " + Why + " "));
        Assert.Equal(("NET60", true, Why), (loose.Terms!.PaymentTerm, loose.Terms.PaymentLoosened, loose.Terms.PaymentChangeNote));
        Assert.Equal(Why, await NoteInDbAsync(w, d.PublicId));
        Assert.Equal(1, await AuditWithCommentAsync(w, d.PublicId, "Forma de pago distinta de la del cliente autorizada por supervisora: " + Why + " " + SalesEditSignatureRules.AuditNote("supervisora")));   // 2026-12-30: y firmó
        var list = await As(w, boss, s => s.Get<SalesOrderService>().ListAsync(null, null, null, false, null, null, 0, 50, default));
        Assert.True(list.Items.Single(i => i.PublicId == d.PublicId).PaymentLoosened);

        // la forma que no cambia no se vuelve a revisar: el vendedor edita otra cosa (y hasta reenvía la misma forma) sin permiso, el motivo se conserva, y la solicita
        var notes = await Patch(w, seller, d.PublicId, new SalesOrderRequest(Notes: "Entregar en la tarde", PaymentMethod: "credit", PaymentTerm: "net60"));
        Assert.Equal(("NET60", Why), (notes.Terms!.PaymentTerm, notes.Terms.PaymentChangeNote));
        var requested = await As(w, seller, s => s.Get<SalesOrderService>().RequestAsync(d.PublicId, null, default));
        Assert.Equal((SalesOrderStatuses.Requested, "NET60", true), (requested.Status, requested.Terms!.PaymentTerm, requested.Terms.PaymentLoosened));

        // cambiar a una que no afloja quita el motivo
        var d2 = await DraftAs(w, boss, new SalesOrderRequest(PaymentMethod: "CREDIT", PaymentTerm: "NET45", PaymentChangeNote: Why));
        Assert.True(d2.Terms!.PaymentLoosened);
        await w.OwnedByAsync(d2.PublicId, seller);   // 2026-12-30: el vendedor solo edita las suyas
        var back = await Patch(w, seller, d2.PublicId, new SalesOrderRequest(PaymentMethod: "CREDIT", PaymentTerm: "NET30", PaymentChangeNote: "esto se ignora"));
        Assert.Equal((false, (string?)null), (back.Terms!.PaymentLoosened, back.Terms.PaymentChangeNote));
        Assert.Null(await NoteInDbAsync(w, d2.PublicId));

        // al crear también: el vendedor no nace con una forma más flexible
        await Assert.ThrowsAsync<ForbiddenException>(() => DraftAs(w, seller, new SalesOrderRequest(PaymentMethod: "CREDIT", PaymentTerm: "NET45", PaymentChangeNote: Why)));
    }

    [SqlServerFact]
    public async Task A_client_without_a_term_is_cash_on_delivery_and_consignment_or_paid_by_rep_only_for_themselves()
    {
        var w = await fx.NewWorldAsync("L260 sin término", products: 1);
        await SetClientTermAsync(w, null);
        var seller = await SellerAsync(w);
        var d = await DraftAs(w, seller);
        Assert.Null(d.Terms!.PaymentMethod);   // nada que prellenar
        var noTerm = await Assert.ThrowsAsync<ForbiddenException>(() => Patch(w, seller, d.PublicId, new SalesOrderRequest(PaymentMethod: "CREDIT", PaymentTerm: "NET15")));
        Assert.Equal("La forma de pago Crédito (15 días) es distinta de la del cliente (sin término de pago: contra entrega): solo quien tiene el permiso «Cambiar términos de pago» (sales.payment.loosen) puede cambiarla, con un motivo.",
            noTerm.Errors!["paymentMethod"][0]);
        Assert.Equal(SalesPaymentMethods.CodAch, (await Patch(w, seller, d.PublicId, new SalesOrderRequest(PaymentMethod: "COD_ACH"))).Terms!.PaymentMethod);

        // un cliente de consignación: solo consignación (Lote 271: contra entrega ya no, sin el permiso); crédito no
        await SetClientTermAsync(w, "CONSIGNMENT");
        var c = await DraftAs(w, seller);
        Assert.Equal((SalesPaymentMethods.Consignment, true), (c.Terms!.PaymentMethod, c.Terms.IsConsignment));
        await Assert.ThrowsAsync<ForbiddenException>(() => Patch(w, seller, c.PublicId, new SalesOrderRequest(PaymentMethod: "COD_CHECK")));
        await Assert.ThrowsAsync<ForbiddenException>(() => Patch(w, seller, c.PublicId, new SalesOrderRequest(PaymentMethod: "CREDIT", PaymentTerm: "NET15")));

        // «cobra el representante»: solo él mismo (y contra entrega)
        await SetClientTermAsync(w, "PK_BY_REP");
        var r = await DraftAs(w, seller);
        Assert.Equal((SalesPaymentMethods.Credit, "PK_BY_REP", false), (r.Terms!.PaymentMethod, r.Terms.PaymentTerm, r.Terms.PaymentLoosened));
        await Assert.ThrowsAsync<ForbiddenException>(() => Patch(w, seller, r.PublicId, new SalesOrderRequest(PaymentMethod: "CREDIT", PaymentTerm: "NET15")));
        await Assert.ThrowsAsync<ForbiddenException>(() => Patch(w, seller, r.PublicId, new SalesOrderRequest(PaymentMethod: "CONSIGNMENT")));
    }

    [SqlServerFact]
    public async Task An_old_order_with_a_flexible_payment_is_not_rejected_when_requested_or_edited()
    {
        var w = await fx.NewWorldAsync("L260 orden vieja", products: 1);
        await SetClientTermAsync(w, "NET30");
        var seller = await SellerAsync(w);
        var d = await DraftAs(w, seller);
        // como quedó antes del lote: crédito a 60 días sin motivo, escrito directo en la base
        await w.ExecAsync($"""
            UPDATE dbo.SalesOrder SET PaymentTermLookupId = (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = N'PaymentTerm' AND InternalCode = N'NET60'), PaymentChanged = 1
            WHERE PublicId = '{d.PublicId}'
            """);
        var edited = await Patch(w, seller, d.PublicId, new SalesOrderRequest(Notes: "sin tocar la forma de pago", IsUrgent: true));
        Assert.Equal(("NET60", false), (edited.Terms!.PaymentTerm, edited.Terms.PaymentLoosened));   // no es retroactivo
        var requested = await As(w, seller, s => s.Get<SalesOrderService>().RequestAsync(d.PublicId, null, default));
        Assert.Equal((SalesOrderStatuses.Requested, "NET60"), (requested.Status, requested.Terms!.PaymentTerm));
    }

    // ---------------------------------------------------------------- la modificación (Lote 249)

    [SqlServerFact]
    public async Task The_modification_of_a_requested_order_follows_the_same_rule()
    {
        var w = await fx.NewWorldAsync("L260 modificación", products: 1);
        await SetClientTermAsync(w, "NET30");
        var seller = await SellerAsync(w);
        var boss = await SupervisorAsync(w);
        var order = await w.OrderAsync((0, 1m));
        await w.OwnedByAsync(order.PublicId, seller);
        await w.SignedByAsync(order.PublicId, boss);   // 2026-12-30
        Assert.Equal("NET30", order.Terms!.PaymentTerm);
        SalesOrderChangeRequest Terms(string method, string? term, string? note = null)
            => RealOrdersKit.Req() with { Terms = new SalesOrderChangeTermsRequest(method, term, PaymentChangeNote: note) };

        // vista previa del vendedor: la forma más flexible sale como bloqueo (con su explicación) y no escribe nada
        var preview = await As(w, seller, s => s.Get<SalesOrderChangeService>().PreviewAsync(order.PublicId, Terms("CREDIT", "NET60"), default));
        Assert.Contains(preview.Blockers, b => b.StartsWith("La forma de pago Crédito (60 días) es distinta de la del cliente (30 días)", StringComparison.Ordinal));
        var denied = await Assert.ThrowsAsync<ForbiddenException>(() => As(w, seller, s => s.Get<SalesOrderChangeService>().CreateAsync(order.PublicId, Terms("CREDIT", "NET60"), default)));
        Assert.Equal(L.PermissionMissing, denied.Message);
        Assert.Equal(0, await w.CountAsync("SalesOrderChange"));

        // Lote 271: endurecer tampoco, sin el permiso (la forma queda bloqueada a la del cliente)
        await Assert.ThrowsAsync<ForbiddenException>(() => As(w, seller, s => s.Get<SalesOrderChangeService>().CreateAsync(order.PublicId, Terms("COD_CHECK", ""), default)));
        Assert.Equal("NET30", (await w.GetAsync(order.PublicId)).Terms!.PaymentTerm);

        // el supervisor: sin motivo 400 (y la vista previa lo dice); con motivo se aplica, la orden guarda el motivo y la bitácora el comentario
        var bossPreview = await As(w, boss, s => s.Get<SalesOrderChangeService>().PreviewAsync(order.PublicId, Terms("CREDIT", "NET45"), default));
        Assert.Contains(L.NoteRequired, bossPreview.Blockers);
        var noNote = await Assert.ThrowsAsync<ValidationException>(() => As(w, boss, s => s.Get<SalesOrderChangeService>().CreateAsync(order.PublicId, Terms("CREDIT", "NET45"), default)));
        Assert.True(noNote.Errors!.ContainsKey("paymentChangeNote"));
        await As(w, boss, s => s.Get<SalesOrderChangeService>().CreateAsync(order.PublicId, Terms("CREDIT", "NET45", Why), default));
        var after = await w.GetAsync(order.PublicId);
        Assert.Equal(("NET45", true, Why), (after.Terms!.PaymentTerm, after.Terms.PaymentLoosened, after.Terms.PaymentChangeNote));
        Assert.Equal(1, await AuditWithCommentAsync(w, order.PublicId, "Forma de pago distinta de la del cliente autorizada por supervisora: " + Why + " " + SalesEditSignatureRules.AuditNote("supervisora")));   // 2026-12-30: y firmó

        // una modificación del vendedor que no toca la forma de pago no se rechaza; la misma forma tampoco
        await As(w, seller, s => s.Get<SalesOrderChangeService>().CreateAsync(order.PublicId, RealOrdersKit.Req() with { Notes = "Llamar antes de llegar" }, default));
        Assert.Equal(Why, (await w.GetAsync(order.PublicId)).Terms!.PaymentChangeNote);
    }

    // ---------------------------------------------------------------- el catálogo del asistente

    [SqlServerFact]
    public async Task The_catalog_brings_the_short_and_the_full_list_and_whether_the_user_can_loosen()
    {
        var w = await fx.NewWorldAsync("L260 catálogo", products: 1);
        var other = await fx.NewWorldAsync("L260 otra compañía", products: 1);
        await SetClientTermAsync(w, "NET30");
        var seller = await SellerAsync(w);
        var boss = await SupervisorAsync(w);

        var cat = await As(w, seller, s => s.Get<SalesCatalogService>().CatalogAsync(w.ClientPublicId, default));
        Assert.Equal(("NET30", false), (cat.ClientPaymentTerm, cat.CanLoosenPayment));
        Assert.Equal(new[] { "CREDIT NET30" }, cat.AllowedPaymentOptions!.Select(o => o.Term is null ? o.Method : $"{o.Method} {o.Term}"));   // Lote 271: solo la del cliente
        Assert.All(cat.AllowedPaymentOptions!, o => Assert.False(o.IsLooser));
        Assert.Equal("CREDIT NET30", cat.AllowedPaymentOptions!.Where(o => o.IsPrefill).Select(o => $"{o.Method} {o.Term}").Single());
        Assert.Equal(new[] { "COD_CHECK", "COD_CASH", "COD_ACH", "CREDIT NET15", "CREDIT NET20", "CREDIT NET30", "CREDIT NET45", "CREDIT NET60", "CREDIT PK_BY_REP", "CONSIGNMENT" },
            cat.PaymentOptions!.Select(o => o.Term is null ? o.Method : $"{o.Method} {o.Term}"));
        Assert.Equal(new[] { "COD_CHECK", "COD_CASH", "COD_ACH", "NET15", "NET20", "NET45", "NET60", "PK_BY_REP", "CONSIGNMENT" }, cat.PaymentOptions!.Where(o => o.IsLooser).Select(o => o.Term ?? o.Method));
        Assert.Equal(("Contra entrega: cheque", "30 días"), (cat.PaymentOptions![0].MethodLabel, cat.PaymentOptions[5].TermLabel));

        Assert.True((await As(w, boss, s => s.Get<SalesCatalogService>().CatalogAsync(w.ClientPublicId, default))).CanLoosenPayment);
        var noClient = await As(w, seller, s => s.Get<SalesCatalogService>().CatalogAsync(null, default));
        Assert.Null(noClient.AllowedPaymentOptions);
        Assert.Null(noClient.PaymentOptions);

        // fuga entre compañías: el cliente y la orden de otra compañía no existen para esta
        await Assert.ThrowsAsync<NotFoundException>(() => As(w, boss, s => s.Get<SalesCatalogService>().CatalogAsync(other.ClientPublicId, default)));
        var foreign = await other.DraftAsync(0, 1m);
        await Assert.ThrowsAsync<NotFoundException>(() => Patch(w, boss, foreign.PublicId, new SalesOrderRequest(PaymentMethod: "CREDIT", PaymentTerm: "NET60", PaymentChangeNote: Why)));
        Assert.Null(await NoteInDbAsync(other, foreign.PublicId));
    }
}
