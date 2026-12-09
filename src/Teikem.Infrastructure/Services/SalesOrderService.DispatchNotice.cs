using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Common;
using Teikem.Domain.Notifications;
using Teikem.Domain.Sales;
using Teikem.Domain.Tenancy;
using Teikem.Infrastructure.Notifications;
using Teikem.Infrastructure.Orders;
using Teikem.Infrastructure.Persistence;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Lote 264 — el aviso al almacén «Orden de venta por despachar (almacén)» (SALES_ORDER_TO_DISPATCH). Sale en los DOS modos de despacho (D-10), UNA vez por orden
/// (clave WH-{guid}), dentro de la transacción de solicitar (o de autorizar la orden detenida por vencido), junto al aviso de orden solicitada. Teikem administra dos
/// reglas con ScopeKey propio que se crean solas la primera vez: «Almacén: orden nueva (campana)» ACTIVA (campana a «Personal del almacén») y «Almacén: orden nueva
/// (correo al grupo)» INACTIVA (correo con «Un solo correo para todos» y sin destinatarios: la enciende el administrador cuando ponga el buzón del grupo). Si ya
/// existen no se tocan (se pueden ajustar o apagar en Sistema → Reglas de aviso). Sin publicador de avisos (pruebas, importaciones) no hace nada.
/// </summary>
public sealed partial class SalesOrderService
{
    /// <summary>
    /// Crea las dos reglas del aviso al almacén si la compañía no las tiene. Se llama ANTES de abrir la transacción de solicitar: dentro de una transacción ajena (la
    /// adición) o con cambios pendientes de quien llama no hace nada (nunca guarda lo de otro); una carrera con otra petición que las crea a la vez se ignora.
    /// </summary>
    private async Task EnsureWarehouseDispatchRulesAsync(CancellationToken ct)
    {
        if (notifications is null || db.Database.CurrentTransaction is not null || db.ChangeTracker.HasChanges()) return;
        if (await db.NotificationRules.AsNoTracking().AnyAsync(r => r.ScopeKey == SalesDispatchNotice.ScopeKey && r.EventCode == SalesEventCodes.OrderToDispatch, ct)) return;
        var def = new SalesEventProvider().Events.First(e => e.Code == SalesEventCodes.OrderToDispatch);
        var tenantId = T.RequireTenantId();
        var bell = await NewManagedRuleAsync(def, tenantId, SalesDispatchNotice.BellRuleName, active: true, NotificationChannels.App, single: false, ct);
        bell.Recipients.Add(new NotificationRuleRecipient { TenantId = tenantId, Kind = NotificationRecipientKinds.Context, Value = SalesDispatchContextRecipients.WarehouseStaff });
        var group = await NewManagedRuleAsync(def, tenantId, SalesDispatchNotice.GroupEmailRuleName, active: false, NotificationChannels.Email, single: true, ct);
        db.NotificationRules.AddRange(bell, group);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (DbExtensions.IsUniqueViolation(ex))
        {
            // otra petición las creó a la vez: valen las suyas (se sueltan solo las de aquí, nada más del contexto)
            foreach (var e in db.ChangeTracker.Entries().Where(e => e.Entity is NotificationRule or NotificationRuleChannel or NotificationRuleRecipient).ToList())
                e.State = EntityState.Detached;
        }
    }

    /// <summary>Una regla administrada con los cuatro canales (las plantillas por omisión del evento) y solo <paramref name="channel"/> encendido.</summary>
    private async Task<NotificationRule> NewManagedRuleAsync(NotificationEventDef def, int tenantId, string baseName, bool active, string channel, bool single, CancellationToken ct)
    {
        var name = baseName;
        if (await db.NotificationRules.AsNoTracking().AnyAsync(r => r.Name == name, ct)) name += " (Teikem)";
        var rule = new NotificationRule
        {
            PublicId = Guid.NewGuid(), TenantId = tenantId, EventCode = def.Code, Name = name, ScopeKey = SalesDispatchNotice.ScopeKey, IsActive = active,
            CreatedAtUtc = DateTime.UtcNow, CreatedBy = tenant.UserId,
        };
        foreach (var c in NotificationChannels.All)
        {
            var cd = def.ChannelDefaultFor(c);
            rule.Channels.Add(new NotificationRuleChannel
            {
                TenantId = tenantId, Channel = c, IsEnabled = c == channel, SingleMessage = single && c == channel && c == NotificationChannels.Email,
                SubjectJson = cd is null ? MultilingualText.Build(def.DefaultSubjectEs, def.DefaultSubjectEn) : MultilingualText.Build(cd.SubjectEs, cd.SubjectEn),
                BodyJson = cd is null ? MultilingualText.Build(def.DefaultBodyEs, def.DefaultBodyEn) : MultilingualText.Build(cd.BodyEs, cd.BodyEn),
            });
        }
        return rule;
    }

    /// <summary>
    /// «Orden por despachar» al almacén (dentro de la transacción de solicitar): una vez por orden. Las variables van en el idioma de la compañía; el proveedor de
    /// contenido (SalesDispatchNoticeContent) las vuelve a armar en el idioma de cada destinatario al enviar.
    /// </summary>
    private async Task NotifyToDispatchAsync(SalesOrder order, CancellationToken ct)
    {
        if (notifications is null) return;
        var company = await db.Tenants.AsNoTracking().IgnoreQueryFilters().FirstOrDefaultAsync(t => t.TenantId == order.TenantId, ct);
        var lang = string.Equals(company?.DefaultLangCode, "en", StringComparison.OrdinalIgnoreCase) ? "en" : "es";
        var format = company is null ? TenantFormatRules.Defaults(TenantFormatRules.DefaultRegion) : TenantFormatRules.Read(company);
        var view = order.DispatchZoneId is int zid ? (await SalesOrderZoneResolver.ViewsAsync(db, new[] { zid }, ct)).GetValueOrDefault(zid) : null;
        var isPickup = ShippingRules.EffectiveMode(order.DeliveryMode, order.ConsigneeId is not null) == SalesDeliveryModes.Pickup;
        await NotifyOrderAsync(SalesEventCodes.OrderToDispatch, order, new Dictionary<string, string?>
        {
            ["zone"] = SalesDispatchNotice.Zone(view?.Code, view?.Name, isPickup, lang),
            ["zoneGroup"] = SalesDispatchNotice.ZoneGroup(view?.ZoneGroupCode),
            ["dispatchDay"] = SalesDispatchNotice.DispatchDay(order.DispatchDate, clock.Today, order.DispatchDate is DateOnly d ? TenantFormatText.Date(d, format) : string.Empty, lang),
            ["total"] = TenantFormatText.Money(TotalOf(order), format),
            ["urgent"] = SalesDispatchNotice.Urgent(order.IsUrgent, lang),
            ["orderLink"] = string.Empty,   // el enlace completo lo pone el proveedor de contenido al enviar (la campana usa el enlace del evento)
            ["scopeKey"] = SalesDispatchNotice.ScopeKey,
        }, SalesDispatchNotice.DedupKey(order.PublicId), ct);
    }
}
