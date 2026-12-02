using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Teikem.Api.Auth;
using Teikem.Domain.Constants;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Services;

namespace Teikem.Api.Controllers;

/// <summary>
/// Sesión actual (/me) y, desde el Lote 8A, el PIN propio para entrar en los aparatos de almacén (Mi cuenta). El PIN es
/// por compañía activa y solo existe con el módulo WMS_LOTSERIAL encendido.
/// </summary>
[ApiController]
[SkipIdempotency("PIN, códigos de recuperación y datos de la sesión")]
[Route("api/v1/me")]
[Authorize]
public sealed class MeController(UserAdminService users, PinService pins, UserPreferenceService preferences, PreferredLanguageService languages) : ControllerBase
{
    /// <summary>Sesión actual: tenant activo, membresías (selector de compañía solo si hay más de una), permisos efectivos, módulos encendidos (menú) y
    /// el idioma guardado de la persona (preferredLang; siempre «es» o «en»).</summary>
    [HttpGet]
    public Task<MeDto> Get(CancellationToken ct) => users.GetMeAsync(ct);

    /// <summary>Estado del PIN propio (definido, bloqueado hasta, última actualización). El PIN nunca se devuelve.</summary>
    [HttpGet("pin"), RequireModule(ModuleKeys.WmsLotSerial)]
    public Task<PinStatusDto> GetPin(CancellationToken ct) => pins.GetMineAsync(ct);

    /// <summary>
    /// Define o cambia el PIN propio: exige la contraseña actual (400 'La contraseña actual es incorrecta.'); PIN de 4 a 6
    /// dígitos (400 'El PIN debe tener de 4 a 6 dígitos.') y no trivial (400 'El PIN no puede ser una secuencia trivial.').
    /// Reinicia el contador de intentos y el bloqueo. Si ya había PIN, cierra las sesiones del usuario en aparatos (su refresh
    /// responde 401).
    /// </summary>
    [HttpPut("pin"), RequireModule(ModuleKeys.WmsLotSerial)]
    public Task<PinStatusDto> SetPin([FromBody] PinSetRequest req, CancellationToken ct) => pins.SetMineAsync(req, ct);

    /// <summary>Quita el PIN propio y cierra las sesiones del usuario en los aparatos de la compañía.</summary>
    [HttpDelete("pin"), RequireModule(ModuleKeys.WmsLotSerial)]
    public async Task<IActionResult> RemovePin(CancellationToken ct) { await pins.RemoveMineAsync(ct); return NoContent(); }

    /// <summary>Una preferencia propia (modo de captura de ventas «sales.entryMode», último almacén «warehouse.last»). Value null = sin guardar. 404 si la clave no existe.</summary>
    [HttpGet("preferences/{key}")]
    public Task<UserPreferenceDto> GetPreference(string key, CancellationToken ct) => preferences.GetAsync(key, ct);

    /// <summary>Guarda una preferencia propia. 400 "El valor de la preferencia no es válido." si el valor no corresponde a la clave.</summary>
    [HttpPut("preferences/{key}")]
    public Task<UserPreferenceDto> SetPreference(string key, [FromBody] UserPreferenceSetRequest req, CancellationToken ct) => preferences.SetAsync(key, req.Value, ct);

    /// <summary>
    /// Mensajes bilingües F2: guarda el idioma preferido de la persona (lo manda el selector de idioma de cada pantalla). Sin permiso especial: cualquier
    /// sesión (personal, portal, chofer, aparatos). Cuerpo {"lang":"es"|"en"}; 400 'El idioma debe ser «es» (español) o «en» (inglés).' con otro valor;
    /// 401 sin sesión. Solo se usa para lo que la persona lee sin la pantalla abierta (correos, avisos) y para arrancar en una computadora nueva.
    /// </summary>
    [HttpPut("language")]
    public Task<PreferredLanguageDto> SetLanguage([FromBody] PreferredLanguageRequest req, CancellationToken ct) => languages.SetMineAsync(req.Lang, ct);
}
