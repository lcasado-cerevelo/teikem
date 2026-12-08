using Microsoft.Extensions.DependencyInjection;
using Teikem.Domain.Constants;
using Teikem.Infrastructure.Services;

namespace Teikem.Infrastructure.Jobs;

/// <summary>
/// Lote 258 — caducidad de las solicitudes de autorización de órdenes con vencido: cada 15 minutos marca EXPIRED las pendientes con más de las horas de la compañía
/// (Tenant.AuthRequestExpiryHours, 48 por omisión) y avisa al vendedor (evento «Autorización de una orden con vencido resuelta»); la orden vuelve a ser editable. Si el
/// módulo de órdenes de venta está apagado no hace nada.
/// </summary>
public sealed class SalesAuthExpiryJob : IScheduledJob
{
    public string Key => JobKeys.SalesAuthExpiry;
    public string NameEs => "Caducar las solicitudes de autorización por vencido";
    public string NameEn => "Expire overdue authorization requests";
    public string DescriptionEs => "Marca caducadas las solicitudes de autorización de órdenes con vencido que nadie resolvió a tiempo y avisa al vendedor; la orden vuelve a ser editable.";
    public string DescriptionEn => "Marks as expired the authorization requests of orders with overdue invoices that nobody resolved in time and notifies the sales rep; the order becomes editable again.";
    public string DefaultKind => JobScheduleKinds.Interval;
    public int? DefaultIntervalSeconds => 900;
    public TimeSpan? DefaultDailyAt => null;
    public bool DefaultEnabled => true;
    public TimeSpan MaxRuntime => TimeSpan.FromMinutes(5);

    public async Task<string?> RunAsync(JobRunContext context, CancellationToken ct)
    {
        var modules = context.Services.GetRequiredService<ModuleService>();
        if (!await modules.IsEnabledAsync(ModuleKeys.SalesOrders, ct)) return "El módulo de órdenes de venta está apagado; no se hizo nada.";
        var expired = await context.Services.GetRequiredService<SalesAuthorizationService>().ExpireDueAsync(context.NowUtc, ct);
        return expired == 0 ? "Ninguna solicitud de autorización por caducar." : $"{expired} solicitud(es) de autorización caducada(s).";
    }
}
