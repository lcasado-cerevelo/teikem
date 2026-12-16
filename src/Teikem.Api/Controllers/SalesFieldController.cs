using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using Teikem.Api.Auth;
using Teikem.Domain.Constants;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Services;

namespace Teikem.Api.Controllers;

/// <summary>
/// Lote 256 — la app del vendedor en campo («Ruta de visitas» en app-movil): su jornada (TRACK = persígueme o CHECKIN = solo llegadas), los puntos del camino,
/// «Llegué a un cliente», la salida de una visita, cerrar la jornada, su historial y los clientes cercanos. Permiso sales.fieldtrack; módulo Órdenes de venta.
/// Cada usuario solo ve y toca SUS jornadas (una ajena o de otra compañía da 404). El usuario y la compañía salen de la sesión; ninguna acción los recibe.
/// </summary>
[ApiController]
[Route("api/v1/sales-field")]
[Authorize]
[RequireModule(ModuleKeys.SalesOrders)]
[RequirePermission(PermissionCatalog.SalesFieldTrack)]
[ProducesResponseType(StatusCodes.Status200OK)]
public sealed class SalesFieldController(SalesFieldService field, SalesFieldReportService report) : ControllerBase
{
    /// <summary>Valores de la app: cada cuánto toma y sube puntos, distancia mínima, radio de cliente cercano, minutos y radio de una parada.</summary>
    [HttpGet("config")]
    public SalesFieldConfigDto Config() => field.Config();

    /// <summary>La jornada abierta del usuario con sus visitas ({active:false, session:null} si no tiene).</summary>
    [HttpGet("sessions/current")]
    public Task<SalesFieldCurrentDto> Current(CancellationToken ct) => field.CurrentAsync(ct);

    /// <summary>Abre una jornada {mode: TRACK|CHECKIN, lat?, lng?}; la abierta anterior se cierra sola (AUTO_CLOSED). 400 modo o ubicación inválidos.</summary>
    [HttpPost("sessions")]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public Task<SalesFieldSessionDto> Start([FromBody] SalesFieldStartRequest req, CancellationToken ct) => field.StartAsync(req, ct);

    /// <summary>Historial propio (take de 1 a 100; 20 por omisión), de la más nueva a la más vieja.</summary>
    [HttpGet("sessions")]
    public Task<IReadOnlyList<SalesFieldSessionListItemDto>> List([FromQuery] int take = 20, CancellationToken ct = default) => field.ListAsync(take, ct);

    /// <summary>
    /// Lote de puntos del camino {points:[{capturedAtUtc, lat, lng, accuracyM?, speedMps?}]} (máximo 200). Descarta lo inválido y lo repetido; acepta lotes tardíos
    /// hasta 24 h después del cierre. 400 más de 200; 404 jornada ajena; 409 cerrada hace más de 24 h.
    /// </summary>
    [HttpPost("sessions/{id:guid}/pings")]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public Task<SalesFieldPingsResultDto> Pings(Guid id, [FromBody] SalesFieldPingsRequest req, CancellationToken ct) => field.AddPingsAsync(id, req, ct);

    /// <summary>
    /// «Llegué a un cliente» {clientId (publicId), lat, lng, accuracyM?, source: MANUAL|SUGGESTED, arrivedAtUtc?, note?}. MANUAL actualiza la ubicación del cliente
    /// (la anterior queda en la visita); SUGGESTED no. 400 datos inválidos; 404 jornada ajena o cliente que no es de la compañía; 409 jornada cerrada.
    /// </summary>
    [HttpPost("sessions/{id:guid}/visits")]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public Task<SalesFieldVisitDto> Visit(Guid id, [FromBody] SalesFieldVisitRequest req, CancellationToken ct) => field.AddVisitAsync(id, req, ct);

    /// <summary>Marca la salida de una visita {leftAtUtc?} (por omisión ahora). 400 antes de la llegada o futura; 404 ajena; 409 ya tenía otra salida.</summary>
    [HttpPost("sessions/{id:guid}/visits/{visitId:guid}/leave")]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public Task<SalesFieldVisitDto> Leave(Guid id, Guid visitId, [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] SalesFieldLeaveRequest? req, CancellationToken ct)
        => field.LeaveAsync(id, visitId, req, ct);

    /// <summary>
    /// «Registrar visita» sin rastreo {clientId (publicId), arrivedAtUtc?, leftAtUtc?, note?}: sin ubicación, sin pedir GPS ni abrir seguimiento. Va a la jornada
    /// abierta (si la llegada cae en ella) o a la jornada «Sin rastreo» del día. 400 datos inválidos (llegada futura o de hace más de 24 h, salida antes de la
    /// llegada); 404 cliente que no es de la compañía.
    /// </summary>
    [HttpPost("visits")]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<SalesFieldVisitDto> UntrackedVisit([FromBody] SalesFieldUntrackedVisitRequest req, CancellationToken ct) => field.AddUntrackedVisitAsync(req, ct);

    /// <summary>Las visitas sin rastreo de hoy del usuario (en orden de llegada).</summary>
    [HttpGet("visits/untracked")]
    public Task<IReadOnlyList<SalesFieldVisitDto>> UntrackedToday(CancellationToken ct) => field.UntrackedTodayAsync(ct);

    /// <summary>Marca la salida de una visita propia {leftAtUtc?} sin decir la jornada. 400 antes de la llegada o futura; 404 ajena; 409 ya tenía otra salida.</summary>
    [HttpPost("visits/{visitId:guid}/leave")]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public Task<SalesFieldVisitDto> LeaveVisit(Guid visitId, [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] SalesFieldLeaveRequest? req, CancellationToken ct)
        => field.LeaveVisitAsync(visitId, req, ct);

    /// <summary>
    /// 2026-12-15 (requerimiento 12) — corrige la fecha y las horas de una visita propia {arrivedAtUtc?, leftAtUtc?} (al menos una). La visita queda con origen MANUAL.
    /// 400 ninguna, futura, salida antes de la llegada, más de 24 horas o llegada fuera de una jornada con rastreo; 404 ajena.
    /// </summary>
    [HttpPatch("visits/{visitId:guid}")]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<SalesFieldVisitDto> EditVisit(Guid visitId, [FromBody] SalesFieldVisitEditRequest req, CancellationToken ct) => field.EditVisitAsync(visitId, req, ct);

    /// <summary>
    /// 2026-12-15 — las visitas PROPIAS de un día (por omisión hoy) con duración, origen, pedidos ligados y la frecuencia de compra de cada cliente (months 3, 6 o 12;
    /// 6 por omisión). 400 ventana inválida.
    /// </summary>
    [HttpGet("day-visits")]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public Task<SalesFieldDayVisitsDto> DayVisits([FromQuery] DateOnly? date, [FromQuery] int? months, CancellationToken ct)
        => report.MyDayVisitsAsync(date, months, ct);

    /// <summary>Cierra la jornada {lat?, lng?}. Repetirlo no cambia nada. 400 ubicación inválida; 404 ajena.</summary>
    [HttpPost("sessions/{id:guid}/end")]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<SalesFieldSessionDto> End(Guid id, [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] SalesFieldEndRequest? req, CancellationToken ct)
        => field.EndAsync(id, req, ct);

    /// <summary>Hasta 5 clientes con ubicación conocida dentro del radio de cliente cercano (code, name, publicId, distanceM). 400 ubicación inválida.</summary>
    [HttpGet("nearby")]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public Task<IReadOnlyList<SalesFieldNearbyClientDto>> Nearby([FromQuery] decimal? lat, [FromQuery] decimal? lng, CancellationToken ct) => field.NearbyAsync(lat, lng, ct);
}
