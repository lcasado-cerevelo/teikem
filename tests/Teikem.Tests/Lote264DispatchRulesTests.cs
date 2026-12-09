using System.Reflection;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Routing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Teikem.Api.Auth;
using Teikem.Api.Controllers;
using Teikem.Domain.Constants;
using Teikem.Domain.Numbering;
using Teikem.Domain.Orders;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Localization;
using Teikem.Infrastructure.Notifications;
using Teikem.Infrastructure.Orders;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 264 — reglas puras del despacho por orden: la lista de órdenes del documento (vacía, más de 100, repetidas), qué estatus tienen documento, la cantidad, el
/// importe y el IVU en proporción de cada línea; el rango y la página de «Despachados»; los textos del aviso al almacén; el renglón del correo de grupo en el
/// registro; la redirección de TEST de un correo de grupo; los destinatarios de un correo de grupo (Brevo y el buzón local); el contador DISPATCHDOC en los
/// catálogos; el evento con su destinatario «Personal del almacén»; el controlador (ruta, módulos y permisos) y cada mensaje exacto con su inglés.
/// </summary>
public sealed class Lote264DispatchRulesTests
{
    // ---------------------------------------------------------------- documento de despacho

    [Fact]
    public void The_order_list_of_a_print_is_validated_and_deduplicated()
    {
        var a = Guid.NewGuid();
        var b = Guid.NewGuid();
        Assert.Equal(new[] { a, b }, SalesDispatchDocumentRules.Distinct(new[] { a, Guid.Empty, b, a }));
        Assert.Empty(SalesDispatchDocumentRules.Distinct(null));
        Assert.Equal("Indique al menos una orden.", SalesDispatchDocumentRules.Validate(Array.Empty<Guid>()));
        Assert.Null(SalesDispatchDocumentRules.Validate(Enumerable.Range(0, 100).Select(_ => Guid.NewGuid()).ToList()));
        Assert.Equal("Se pueden imprimir como máximo 100 documentos a la vez.", SalesDispatchDocumentRules.Validate(Enumerable.Range(0, 101).Select(_ => Guid.NewGuid()).ToList()));
        // 150 entradas con solo 2 distintas: cuentan las distintas
        Assert.Null(SalesDispatchDocumentRules.Validate(SalesDispatchDocumentRules.Distinct(Enumerable.Repeat(a, 75).Concat(Enumerable.Repeat(b, 75)))));
    }

    [Fact]
    public void Only_requested_partial_and_shipped_orders_have_a_dispatch_document()
    {
        Assert.True(SalesDispatchDocumentRules.Printable(SalesOrderStatuses.Requested));
        Assert.True(SalesDispatchDocumentRules.Printable(SalesOrderStatuses.Partial));
        Assert.True(SalesDispatchDocumentRules.Printable(SalesOrderStatuses.Shipped));
        Assert.False(SalesDispatchDocumentRules.Printable(SalesOrderStatuses.Draft));
        Assert.False(SalesDispatchDocumentRules.Printable(SalesOrderStatuses.Cancelled));
        Assert.False(SalesDispatchDocumentRules.Printable(string.Empty));
        Assert.Equal("La orden OV-00012 no está solicitada: no tiene documento de despacho.", SalesDispatchDocumentRules.NotRequested("OV-00012"));
    }

    [Fact]
    public void Each_line_carries_what_goes_out_its_amount_and_its_tax_in_proportion()
    {
        // lo despachado + lo reservado; el backorder no va
        Assert.Equal(7m, SalesDispatchDocumentRules.LineQuantity(3m, 4m));
        Assert.Equal(4m, SalesDispatchDocumentRules.LineQuantity(-1m, 4m));
        Assert.Equal(0m, SalesDispatchDocumentRules.LineQuantity(0m, 0m));
        Assert.Equal(33.33m, SalesDispatchDocumentRules.LineAmount(3m, 11.11m));
        Assert.Equal(0.67m, SalesDispatchDocumentRules.LineAmount(1m, 0.665m));   // a la mitad, hacia arriba
        // sale todo: el IVU guardado tal cual; sale una parte: en proporción y redondeado; exenta o sin cantidad: 0
        Assert.Equal(1.1500m, SalesDispatchDocumentRules.LineTax(1.1500m, 10m, 10m, false));
        Assert.Equal(0.69m, SalesDispatchDocumentRules.LineTax(1.15m, 10m, 6m, false));
        Assert.Equal(0m, SalesDispatchDocumentRules.LineTax(1.15m, 10m, 6m, true));
        Assert.Equal(0m, SalesDispatchDocumentRules.LineTax(1.15m, 10m, 0m, false));
        Assert.Equal(1.15m, SalesDispatchDocumentRules.LineTax(1.15m, 0m, 3m, false));
    }

    // ---------------------------------------------------------------- tablero

    [Fact]
    public void The_dispatched_range_defaults_to_today_and_is_validated()
    {
        var today = new DateOnly(2026, 12, 9);
        Assert.Equal((today, today, (string?)null, (string?)null), SalesDispatchBoardQueryRules.Range(null, null, today));
        Assert.Equal((new DateOnly(2026, 12, 1), today, (string?)null, (string?)null), SalesDispatchBoardQueryRules.Range(new DateOnly(2026, 12, 1), null, today));
        Assert.Equal((new DateOnly(2026, 12, 1), new DateOnly(2026, 12, 1), (string?)null, (string?)null), SalesDispatchBoardQueryRules.Range(null, new DateOnly(2026, 12, 1), today));
        var inverted = SalesDispatchBoardQueryRules.Range(new DateOnly(2026, 12, 10), new DateOnly(2026, 12, 1), today);
        Assert.Equal(("La fecha inicial de «Despachados» no puede ser posterior a la final.", "from"), (inverted.Error, inverted.Field));
        var tooLong = SalesDispatchBoardQueryRules.Range(new DateOnly(2025, 1, 1), today, today);
        Assert.Equal(("El rango de «Despachados» no puede pasar de 366 días.", "to"), (tooLong.Error, tooLong.Field));
        Assert.Null(SalesDispatchBoardQueryRules.Range(today.AddDays(-365), today, today).Error);   // 366 días contando los dos extremos
    }

    [Fact]
    public void The_dispatched_page_is_capped_at_200_and_the_search_is_trimmed()
    {
        Assert.Equal((0, 50), SalesDispatchBoardQueryRules.Page(-5, 0));
        Assert.Equal((10, 200), SalesDispatchBoardQueryRules.Page(10, 5000));
        Assert.Equal((0, 1), SalesDispatchBoardQueryRules.Page(0, 1));
        Assert.Null(SalesDispatchBoardQueryRules.Search("   "));
        Assert.Equal("OV-1", SalesDispatchBoardQueryRules.Search("  OV-1 "));
        Assert.Equal(100, SalesDispatchBoardQueryRules.Search(new string('x', 300))!.Length);
    }

    // ---------------------------------------------------------------- aviso al almacén

    [Fact]
    public void The_warehouse_notice_texts_in_spanish_and_english()
    {
        var today = new DateOnly(2026, 12, 9);
        Assert.Equal("PONCE · Ponce", SalesDispatchNotice.Zone("PONCE", "Ponce", false, "es"));
        Assert.Equal("SJ", SalesDispatchNotice.Zone("SJ", "SJ", false, "es"));
        Assert.Equal("Sin zona", SalesDispatchNotice.Zone(null, null, false, "es"));
        Assert.Equal("No zone", SalesDispatchNotice.Zone(null, null, false, "en"));
        Assert.Equal("Recoge (no sale camión)", SalesDispatchNotice.Zone("PONCE", "Ponce", true, "es"));
        Assert.Equal("Pickup (no truck)", SalesDispatchNotice.Zone(null, null, true, "en"));
        Assert.Equal(("ISLA", "—"), (SalesDispatchNotice.ZoneGroup(" ISLA "), SalesDispatchNotice.ZoneGroup(null)));
        Assert.Equal("Sale hoy", SalesDispatchNotice.DispatchDay(today, today, "12/09/2026", "es"));
        Assert.Equal("Sale hoy", SalesDispatchNotice.DispatchDay(null, today, string.Empty, "es"));
        Assert.Equal("Ships today", SalesDispatchNotice.DispatchDay(today.AddDays(-2), today, "12/07/2026", "en"));
        Assert.Equal("Sale el 12/10/2026", SalesDispatchNotice.DispatchDay(today.AddDays(1), today, "12/10/2026", "es"));
        Assert.Equal("Ships on 12/10/2026", SalesDispatchNotice.DispatchDay(today.AddDays(1), today, "12/10/2026", "en"));
        Assert.Equal(("URGENTE", "URGENT", ""), (SalesDispatchNotice.Urgent(true, "es"), SalesDispatchNotice.Urgent(true, "en"), SalesDispatchNotice.Urgent(false, "es")));
        var key = SalesDispatchNotice.DedupKey(Guid.Parse("0f8fad5b-d9cb-469f-a165-70867728950e"));
        Assert.Equal("WH-0f8fad5bd9cb469fa16570867728950e", key);
        Assert.True(key.Length <= NotificationPublisher.MaxDedupKeyLength);
        Assert.True(SalesDispatchNotice.ScopeKey.Length <= 40);
    }

    [Fact]
    public void The_event_is_declared_with_its_warehouse_staff_recipient_and_valid_templates()
    {
        var def = new SalesEventProvider().Events.Single(e => e.Code == SalesEventCodes.OrderToDispatch);
        Assert.Equal(("Orden de venta por despachar (almacén)", "Sales order to dispatch (warehouse)"), (def.NameEs, def.NameEn));
        Assert.Equal(ModuleKeys.SalesOrders, def.ModuleKey);
        Assert.True(def.IsOptional);
        Assert.Contains(SalesEventCodes.OrderToDispatch, SalesEventCodes.All);
        foreach (var v in new[] { "orderNumber", "client", "warehouse", "zone", "zoneGroup", "dispatchDay", "total", "urgent", "orderLink", "orderPublicId" })
            Assert.Contains(def.Variables, x => x.Name == v);
        var staff = Assert.Single(def.ContextRecipients!);
        Assert.Equal((SalesDispatchContextRecipients.WarehouseStaff, true, NotificationAudience.Staff), (staff.Key, staff.IsDefault, staff.Audience));
        NotificationEventDefRules.Validate(def);
        var allowed = def.Variables.Select(v => v.Name).ToHashSet();
        foreach (var t in new[] { def.DefaultSubjectEs, def.DefaultSubjectEn, def.DefaultBodyEs, def.DefaultBodyEn })
            Assert.All(NotificationRules.VariablesOf(t), v => Assert.Contains(v, allowed));
        Assert.Equal("SALES", NotificationEventCategories.Of(def.Code));
        // el catálogo de eventos se arma con él (la revisión de definiciones no lo rechaza)
        Assert.NotNull(new NotificationEventCatalog(new INotificationEventProvider[] { new SalesEventProvider() }).Find(SalesEventCodes.OrderToDispatch));
    }

    [Fact]
    public void The_sample_content_of_the_warehouse_notice_needs_no_database()
    {
        var content = new SalesDispatchNoticeContent(null!, new ConfigurationBuilder().Build());
        var es = content.Sample(SalesEventCodes.OrderToDispatch, NotificationAudience.Staff, "es");
        Assert.Equal(("PONCE · Ponce", "Sale hoy", "URGENTE"), (es.Values["zone"], es.Values["dispatchDay"], es.Values["urgent"]));
        Assert.Equal("Ships today", content.Sample(SalesEventCodes.OrderToDispatch, NotificationAudience.Staff, "en").Values["dispatchDay"]);
        Assert.Equal(string.Empty, content.OrderLink(Guid.NewGuid()));   // sin Notifications:WebBaseUrl no hay enlace
        var withBase = new SalesDispatchNoticeContent(null!, new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["Notifications:WebBaseUrl"] = "https://teikem.example/" }).Build());
        Assert.Equal("https://teikem.example/warehouse/pick-batches?order=0f8fad5bd9cb469fa16570867728950e", withBase.OrderLink(Guid.Parse("0f8fad5b-d9cb-469f-a165-70867728950e")));
        Assert.Equal(new[] { SalesEventCodes.OrderToDispatch }, content.EventCodes);
    }

    // ---------------------------------------------------------------- un solo correo para todos

    [Fact]
    public void The_group_email_log_row_lists_everyone_and_is_cut_at_200()
    {
        Assert.Equal("grupo (2): ana@x.com, beto@x.com", NotificationRules.GroupLogRecipient(new[] { "ana@x.com", "beto@x.com" }));
        var many = Enumerable.Range(1, 30).Select(i => $"persona{i}@almacen.example").ToList();
        var row = NotificationRules.GroupLogRecipient(many);
        Assert.Equal(200, row.Length);
        Assert.StartsWith("grupo (30): persona1@almacen.example, ", row);
        Assert.EndsWith("…", row);
        Assert.Equal("\"Un solo correo para todos\" solo vale para el canal correo.", NotificationRules.SingleMessageOnlyEmailMessage);
    }

    [Fact]
    public void A_group_email_normalizes_its_recipients()
    {
        Assert.Equal(new[] { "a@x.com", "B@x.com" }, EmailRecipientRules.Normalize(new[] { " a@x.com ", "", null, "B@x.com", "A@X.com" }));
        var single = new EmailMessage("a@x.com", null, "s", "<p>h</p>");
        Assert.False(single.IsGroup);
        Assert.Equal(new[] { "a@x.com" }, single.Recipients);
        var group = new EmailMessage("a@x.com", null, "s", "<p>h</p>", ToEmails: new[] { "a@x.com", "b@x.com", "A@x.com" });
        Assert.True(group.IsGroup);
        Assert.Equal(new[] { "a@x.com", "b@x.com" }, group.Recipients);
        Assert.False(new EmailMessage("a@x.com", null, "s", "h", ToEmails: new[] { "a@x.com" }).IsGroup);
    }

    [Fact]
    public void In_test_the_whole_group_goes_to_the_redirect_mailbox()
    {
        var list = new[] { "ana@cliente.com", "beto@almacen.com" };
        // sin redirección: la lista tal cual
        var none = EmailRedirectRules.ApplyGroup(new EmailRedirectOptions(), list, "Asunto", "<p>x</p>");
        Assert.Equal((false, "Asunto"), (none.Redirected, none.Subject));
        Assert.Equal(list, none.ToEmails);
        // con redirección: UN destino (con «+grupo»), el asunto marcado y la franja con todos los originales
        var o = new EmailRedirectOptions { RedirectTo = "teikem@cerevelo.com", ExceptDomains = new[] { "cerevelo.com" } };
        var r = EmailRedirectRules.ApplyGroup(o, list, "Asunto", "<p>x</p>");
        Assert.True(r.Redirected);
        Assert.Equal(new[] { "teikem+grupo@cerevelo.com" }, r.ToEmails);
        Assert.Equal("[TEST → grupo (2)] Asunto", r.Subject);
        Assert.Contains("ana@cliente.com, beto@almacen.com", r.HtmlContent);
        Assert.EndsWith("<p>x</p>", r.HtmlContent);
        // sin «más»: el buzón tal cual
        Assert.Equal(new[] { "teikem@cerevelo.com" }, EmailRedirectRules.ApplyGroup(new EmailRedirectOptions { RedirectTo = "teikem@cerevelo.com", PlusAddressing = false }, list, "A", "b").ToEmails);
        // todos de un dominio exceptuado: sale igual; mezclado con otros: la lista ENTERA se desvía
        var all = EmailRedirectRules.ApplyGroup(o, new[] { "luis@cerevelo.com", "ana@cerevelo.com" }, "A", "b");
        Assert.Equal((false, 2), (all.Redirected, all.ToEmails.Count));
        var mixed = EmailRedirectRules.ApplyGroup(o, new[] { "luis@cerevelo.com", "ana@cliente.com" }, "A", "b");
        Assert.Equal((true, 1), (mixed.Redirected, mixed.ToEmails.Count));
    }

    [Fact]
    public void The_local_mailbox_puts_everyone_in_to()
    {
        var smtp = new SmtpEmailSender(new ConfigurationBuilder().Build(), NullLogger<SmtpEmailSender>.Instance);
        using var group = smtp.BuildMessage(new EmailMessage("a@x.com", null, "Asunto", "<p>h</p>", "Compañía", ToEmails: new[] { "a@x.com", "b@x.com" }));
        Assert.Equal(new[] { "a@x.com", "b@x.com" }, group.To.Mailboxes.Select(m => m.Address));
        using var one = smtp.BuildMessage(new EmailMessage("a@x.com", "Ana", "Asunto", "<p>h</p>"));
        Assert.Equal(("a@x.com", "Ana"), (one.To.Mailboxes.Single().Address, one.To.Mailboxes.Single().Name));
    }

    [Fact]
    public void The_channel_sender_passes_the_group_to_the_email_sender()
    {
        var fake = new CapturingEmailSender();
        var channel = new EmailChannelSender(fake);
        var d = new NotificationDelivery(1, "Compañía", SalesEventCodes.OrderToDispatch, 5, 7, null, "a@x.com", null, "Asunto", "texto", "<p>h</p>", null, true, null,
            new[] { "a@x.com", "b@x.com" });
        Assert.Equal(Teikem.Domain.Notifications.NotificationLogStatuses.Sent, channel.SendAsync(d, default).GetAwaiter().GetResult().Status);
        var m = Assert.Single(fake.Sent);
        Assert.Equal(new[] { "a@x.com", "b@x.com" }, m.Recipients);
        // un solo destinatario: como siempre, sin lista
        channel.SendAsync(d with { GroupEmails = null }, default).GetAwaiter().GetResult();
        Assert.Null(fake.Sent[1].ToEmails);
    }

    // ---------------------------------------------------------------- numeración

    [Fact]
    public void The_dispatch_document_counter_is_registered_everywhere()
    {
        var doc = NumberDocumentCatalog.Get(SalesDispatchDocumentCodes.NumberKind);
        Assert.Equal(("Documento de despacho", "Dispatch document", NumberDocumentCatalog.Groups.Sales, ModuleKeys.SalesOrders, "DSP-#####"),
            (doc.NameEs, doc.NameEn, doc.Group, doc.ModuleKey, doc.DefaultPattern));
        Assert.True(NumberingRules.IsKnownKind(SalesDispatchDocumentCodes.NumberKind));
        Assert.Contains(SalesDispatchDocumentCodes.NumberKind, NumberExistence.CheckedKinds);
        Assert.Equal("DSP-00042", NumberTemplate.Render(doc.DefaultPattern, 42, new NumberTemplate.Values(new DateTime(2026, 12, 9))));
    }

    // ---------------------------------------------------------------- controlador

    [Fact]
    public void The_controller_needs_both_modules_and_both_permissions()
    {
        var t = typeof(SalesDispatchController);
        Assert.Equal("api/v1/sales-dispatch", t.GetCustomAttribute<RouteAttribute>()!.Template);
        Assert.Contains(t.GetCustomAttributes<AuthorizeAttribute>(inherit: false), a => a.GetType() == typeof(AuthorizeAttribute));
        Assert.Null(t.GetCustomAttribute<AllowAnonymousAttribute>());
        Assert.Equal(new[] { ModuleKeys.SalesOrders }, t.GetCustomAttributes<RequireModuleAttribute>(inherit: false).Select(a => a.ModuleKey));
        Assert.Equal(new[] { RequirePermissionAttribute.Prefix + "pickbatches.view" }, t.GetCustomAttributes<RequirePermissionAttribute>(inherit: false).Select(a => a.Policy));
        var expected = new Dictionary<string, (string Verb, string Template)> { ["Board"] = ("GET", "board"), ["Documents"] = ("POST", "documents") };
        var actions = t.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly).ToList();
        Assert.Equal(expected.Keys.OrderBy(x => x), actions.Select(a => a.Name).OrderBy(x => x));
        foreach (var a in actions)
        {
            var http = Assert.Single(a.GetCustomAttributes<HttpMethodAttribute>());
            Assert.Equal(new[] { expected[a.Name].Verb }, http.HttpMethods);
            Assert.Equal(expected[a.Name].Template, http.Template);
            Assert.Equal(new[] { ModuleKeys.WmsLotSerial }, a.GetCustomAttributes<RequireModuleAttribute>().Select(m => m.ModuleKey));
            Assert.Equal(new[] { RequirePermissionAttribute.Prefix + PermissionCatalog.SalesView }, a.GetCustomAttributes<RequirePermissionAttribute>().Select(p => p.Policy));
            Assert.DoesNotContain(a.GetParameters(), p => string.Equals(p.Name, "tenantId", StringComparison.OrdinalIgnoreCase));
        }
        // AuthorizeAttribute admite varios: los dos permisos (clase y acción) se exigen a la vez
        Assert.True(typeof(AuthorizeAttribute).GetCustomAttribute<AttributeUsageAttribute>()!.AllowMultiple);
    }

    // ---------------------------------------------------------------- mensajes y su inglés

    [Fact]
    public void Every_new_message_has_its_english_version()
    {
        var en = new MessageLocalizer();
        Assert.Equal("Indicate at least one order.", en.Localize(SalesDispatchDocumentRules.OrdersRequired, "en"));
        Assert.Equal("You can print at most 100 documents at a time.", en.Localize(SalesDispatchDocumentRules.TooMany, "en"));
        Assert.Equal("Order OV-00012 is not requested: it has no dispatch document.", en.Localize(SalesDispatchDocumentRules.NotRequested("OV-00012"), "en"));
        Assert.Equal("The start date of «Dispatched» cannot be after the end date.", en.Localize(SalesDispatchBoardQueryRules.RangeInverted, "en"));
        Assert.Equal("The «Dispatched» range cannot exceed 366 days.", en.Localize(SalesDispatchBoardQueryRules.RangeTooLong, "en"));
        Assert.Equal("\"One email for everyone\" only applies to the email channel.", en.Localize(NotificationRules.SingleMessageOnlyEmailMessage, "en"));
        Assert.Equal("The dispatch document changed while it was being printed. Try again.", en.Localize(Teikem.Infrastructure.Services.SalesDispatchService.Concurrency, "en"));
        Assert.Equal("Nobody in the company has the permission to pick (warehouse.pick).", en.Localize(SalesDispatchNoticeContent.NoStaffReason, "en"));
    }

    /// <summary>Un correo falso que anota el mensaje completo (con la lista del correo de grupo).</summary>
    private sealed class CapturingEmailSender : ITransactionalEmailSender
    {
        public List<EmailMessage> Sent { get; } = new();
        public bool IsConfigured => true;
        public Task SendAsync(string toEmail, string? toName, string subject, string htmlContent, CancellationToken ct, string? companyName = null)
        {
            Sent.Add(new EmailMessage(toEmail, toName, subject, htmlContent, companyName));
            return Task.CompletedTask;
        }
        public Task SendAsync(EmailMessage message, CancellationToken ct)
        {
            Sent.Add(message);
            return Task.CompletedTask;
        }
    }
}
