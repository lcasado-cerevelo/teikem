using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Clients;
using Teikem.Domain.Constants;
using Teikem.Domain.Files;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Lote 223: la orden de venta como dueña de archivos (la firma de quien autoriza): existe en la compañía (el filtro de tenant hace el resto). 2026-12-30: leer lo que cuelga de
/// ella exige poder verla y agregar o quitar, su regla de edición (<see cref="SalesOrderAccess"/>); sin <paramref name="access"/> (pruebas en memoria) solo se revisa que exista.
/// </summary>
public sealed class SalesOrderOwnedEntityResolver(TeikemDbContext db, SalesOrderAccess? access = null) : IOwnedEntityResolver
{
    public string EntityTypeCode => SalesCodes.EntityType;
    public Task<bool> ExistsInTenantAsync(int id, CancellationToken ct) => db.Set<SalesOrder>().AsNoTracking().AnyAsync(o => o.SalesOrderId == id, ct);
    public Task EnsureReadableAsync(int id, CancellationToken ct) => access?.EnsureVisibleAsync(id, ct) ?? Task.CompletedTask;
    public Task EnsureWritableAsync(int id, CancellationToken ct) => access?.EnsureCanEditAsync(id, ct) ?? Task.CompletedTask;
}

/// <summary>
/// Lote 223 (P3 del pedido de vendedores) — lo que el pedido guiado necesita del servidor además de crear y editar el borrador (POST / PATCH con `step`):
/// - <b>Firma de quien autoriza</b>: la imagen dibujada (PNG o JPG) se guarda cifrada como StoredFile SIGNATURE de la orden y se liga a SalesOrder.SignatureFileId, con el
///   nombre (AuthorizedByName) si viene. Solo en borrador. Cambiarla deja la anterior desligada (no se borra); quitarla solo la desliga. Se ve por GET /files/{id} con sales.view.
/// - <b>Enviar pedido</b>: reautenticación del propio vendedor y, en seguida, solicitar (valida inventario y crédito y reserva; un prospecto deja la orden esperando su
///   aprobación). PASSWORD = la contraseña (y el código MFA si lo tiene) con el mismo bloqueo por cuenta que /auth/reauth; BIOMETRIC = la app ya validó la huella o el rostro y
///   el servidor exige que la sesión traiga una verificación reciente (AAL2) dentro de la ventana de la compañía: la huella nunca se salta el MFA. Queda en
///   SalesOrder.SubmittedWithAuth y en la bitácora de seguridad (REAUTH, stage = sales_submit, con la sesión: quién, cuándo y desde qué sesión o teléfono).
/// - <b>Lote 261</b>: el modo de la compañía (Tenant.SalesSubmitReauthMode) decide si los envíos siguientes se confirman con la verificación de la sesión (WINDOW, SESSION) o si
///   desde la red de confianza basta la contraseña (TRUSTED_NETWORK); GET /sales-orders/submit-auth le dice a la web y a la app qué pedir.
/// </summary>
public sealed class SalesDraftService(TeikemDbContext db, ITenantContext tenant, SalesOrderService sales, StoredFileService files, AuthService auth, ISecurityEventWriter security)
{
    private TenantContext T => (TenantContext)tenant;

    // ---------------------------------------------------------------- firma de quien autoriza

    /// <summary>Sube la firma dibujada y la liga a la orden (con el nombre de quien autoriza si viene; "" lo quita). 400 sin imagen o si no es PNG/JPG; 422 si no es borrador.</summary>
    public async Task<SalesOrderDto> SetSignatureAsync(Guid publicId, string? authorizedByName, string? fileName, string? contentType, ReadOnlyMemory<byte> content, CancellationToken ct)
    {
        await sales.EnsureCanEditAsync(publicId, ct);   // 2026-12-30: la de otro vendedor, solo con sales.editothers y firmando
        if (content.Length == 0) throw new ValidationException("file", SalesDraftStepRules.SignatureRequiredFile);
        if (!SalesDraftStepRules.IsSignatureType(StoredFileRules.SniffContentType(content.Span))) throw new ValidationException("file", SalesDraftStepRules.SignatureNotImage);
        string? name = null;
        if (authorizedByName is not null)
        {
            var (n, e) = SalesOrderExtraRules.NormalizeAuthorizedBy(authorizedByName);
            if (e is not null) throw new ValidationException("authorizedByName", e);
            name = n;
        }
        var orderId = await DraftIdAsync(publicId, ct);
        var file = await files.AttachAsync(SalesCodes.EntityType, orderId, StoredFileCodes.KindSignature, string.IsNullOrWhiteSpace(fileName) ? "firma" : fileName, contentType,
            content, ct, enforceOwnerWrite: false);   // sales.create ya lo exige el endpoint
        var fileId = await db.Set<StoredFile>().AsNoTracking().Where(f => f.PublicId == file.PublicId).Select(f => f.StoredFileId).FirstAsync(ct);
        await MutateDraftAsync(publicId, o =>
        {
            o.SignatureFileId = fileId;
            if (authorizedByName is not null) o.AuthorizedByName = name;
        }, ct);
        return await sales.GetAsync(publicId, ct);
    }

    /// <summary>Desliga la firma de la orden (el archivo se queda, desligado). 422 si no es borrador.</summary>
    public async Task<SalesOrderDto> ClearSignatureAsync(Guid publicId, CancellationToken ct)
    {
        await sales.EnsureCanEditAsync(publicId, ct);   // 2026-12-30
        await MutateDraftAsync(publicId, o => o.SignatureFileId = null, ct);
        return await sales.GetAsync(publicId, ct);
    }

    // ---------------------------------------------------------------- enviar pedido

    /// <summary>
    /// «Enviar pedido»: valida la orden (borrador, con productos, con a dónde entregar si es entrega, con la firma que exige el cliente), reautentica al vendedor y la solicita.
    /// 400 sin forma de reautenticación, sin contraseña, con contraseña o código MFA incorrectos (el intento cuenta para el bloqueo de la cuenta); 403 aal2_required si BIOMETRIC
    /// llega sin una verificación reciente; luego lo de solicitar (409 faltante, 422 crédito, etc.).
    /// Lote 261 — según el modo de la compañía (Tenant.SalesSubmitReauthMode, SalesSubmitReauthRules.Decide): ALWAYS como siempre; WINDOW acepta además SESSION (sin pedir nada)
    /// mientras la sesión tenga una verificación reciente (si no, 403 aal2_required); TRUSTED_NETWORK desde la red de confianza pide con PASSWORD solo la contraseña (sin el código
    /// MFA y sin renovar la verificación de la sesión). SESSION con otro modo = 400 en authMethod.
    /// </summary>
    public async Task<SalesOrderDto> SubmitAsync(Guid publicId, SalesOrderSubmitRequest? req, long sessionId, CancellationToken ct)
    {
        req ??= new SalesOrderSubmitRequest();
        await sales.EnsureCanEditAsync(publicId, ct);   // 2026-12-30: la de otro vendedor, solo con sales.editothers y firmada; antes de gastar un intento de contraseña
        // 2026-12-30: WEB no confirma nada; es el mismo camino que POST /request (SalesSubmitAuth.Web)
        var web = string.Equals(req.AuthMethod?.Trim(), SalesSubmitAuth.Web, StringComparison.OrdinalIgnoreCase);
        var (method, policy) = web ? (SalesSubmitAuth.Web, default) : await ParseSubmitMethodAsync(req, ct);

        // la orden primero: no se gasta un intento de contraseña en un pedido que no se puede enviar
        var order = await db.Set<SalesOrder>().AsNoTracking().Where(o => o.PublicId == publicId)
            .Select(o => new { o.SalesOrderId, o.StatusCodeId, o.ClientId, o.DeliveryMode, o.ConsigneeId, o.AuthorizedByName, o.SignatureFileId }).FirstOrDefaultAsync(ct) ?? throw NotFound();
        if (await StatusCodeAsync(order.StatusCodeId, ct) != SalesOrderStatuses.Draft) throw new StatusRuleException(SalesRules.OnlyDraftRequestable);
        if (!await db.Set<SalesOrderLine>().AnyAsync(l => l.SalesOrderId == order.SalesOrderId, ct)) throw new ValidationException("lines", SalesRules.LinesRequired);
        if (SalesDraftStepRules.MissingConsignee(order.DeliveryMode, order.ConsigneeId is not null))
            throw new ValidationException("consigneePublicId", SalesDraftStepRules.ConsigneeRequired);
        var requiresSignature = await db.Set<Client>().AsNoTracking().Where(c => c.ClientId == order.ClientId).Select(c => c.RequireOrderSignature).FirstOrDefaultAsync(ct);
        if (SalesOrderExtraRules.MissingRequiredSignature(requiresSignature, order.AuthorizedByName, order.SignatureFileId))
            throw new ValidationException("signature", SalesOrderExtraRules.SignatureRequired);

        var request = new SalesOrderRequestRequest(req.AllowBackorder, req.OverrideCredit, req.Comment, req.OverrideOverdue);
        if (web) return await sales.RequestAsync(publicId, request, ct);
        var confirmation = await VerifySubmitterAsync(method, policy, req, sessionId, ct);

        var result = await sales.RequestAsync(publicId, request, ct, method);
        await WriteSubmitEventAsync(confirmation, publicId, result.Number, sessionId, null, ct);
        return result;
    }

    // ---------------------------------------------------------------- firma para editar la orden de otro vendedor

    /// <summary>
    /// 2026-12-30 (pedido de Luis) — quien tiene sales.editothers firma con SU contraseña para editar la orden de otro vendedor: la misma verificación que «Enviar pedido» con
    /// PASSWORD (el código MFA solo si la persona lo tiene y la compañía o su membresía lo exigen; la contraseña mala cuenta para el bloqueo: 400 en password o mfaCode).
    /// La firma vale <see cref="SalesEditSignatureRules.ValidMinutes"/> minutos, solo para esta orden y esta persona. 404 si no ve la orden; 403 sin sales.editothers.
    /// </summary>
    public async Task<SalesEditSignatureDto> SignEditAsync(Guid publicId, SalesEditSignatureRequest? req, long sessionId, CancellationToken ct)
    {
        var number = await sales.EnsureCanSignAsync(publicId, ct);
        var confirmation = await VerifyPasswordOfAsync(req?.Password, req?.MfaCode, SalesEditSignatureRules.SignatureRequired, sessionId, ct);
        var expiresAt = await sales.RecordEditSignatureAsync(publicId, ct);
        await WriteSubmitEventAsync(confirmation, publicId, number, sessionId, new Dictionary<string, object?> { ["stage"] = "sales_edit_signature", ["expiresAtUtc"] = expiresAt }, ct);
        return new SalesEditSignatureDto(expiresAt);
    }

    /// <summary>
    /// 2026-12-30 — la contraseña de quien pregunta con las reglas de «Enviar pedido» (la firma de edición y el registro del teléfono): 400 en password (vacía =
    /// <paramref name="emptyMessage"/>) o en mfaCode, que solo hace falta si la persona lo tiene y la compañía o su membresía lo exigen.
    /// </summary>
    public async Task<SubmitConfirmation> VerifyPasswordOfAsync(string? password, string? mfaCode, string emptyMessage, long sessionId, CancellationToken ct)
    {
        if (string.IsNullOrEmpty(password)) throw new ValidationException("password", emptyMessage);
        var submit = new SalesOrderSubmitRequest(SalesSubmitAuth.Password, password, mfaCode);
        var (method, policy) = await ParseSubmitMethodAsync(submit, ct);
        return await VerifySubmitterAsync(method, policy, submit, sessionId, ct);
    }

    /// <summary>
    /// Lote 266 — la confirmación que ya pasó (método, modo de la compañía y, si se saltó el MFA desde la red de confianza, cuál): la usan «Enviar pedido» y la
    /// sincronización de pedidos sin conexión (que confirma UNA vez por envío de varios pedidos).
    /// </summary>
    /// Lote 271: <c>MfaSkippedByPolicy</c> = el código no se pidió porque ni la compañía ni la membresía exigen MFA (la bitácora lo dice: mfaSkipped = company_policy).
    public sealed record SubmitConfirmation(string Method, string Mode, string? TrustedNetworkName, string? TrustedNetworkCidr, bool MfaSkippedByPolicy = false);

    /// <summary>
    /// Lote 266 (extraído de SubmitAsync) — lee el método de confirmación (400 sin él o desconocido) y el modo de la compañía; SESSION fuera del modo WINDOW = 400 en
    /// authMethod. No toca la contraseña.
    /// </summary>
    public async Task<(string Method, (string Mode, int Window) Policy)> ParseSubmitMethodAsync(SalesOrderSubmitRequest req, CancellationToken ct)
    {
        var (method, error) = SalesOrderExtraRules.ParseSubmitAuth(req.AuthMethod);
        if (error is not null) throw new ValidationException("authMethod", error);
        if (method is null) throw new ValidationException("authMethod", SalesDraftStepRules.SubmitAuthRequired);
        T.RequireUserId();
        var policy = await PolicyAsync(ct);
        if (method == SalesSubmitAuth.Session && policy.Mode != SalesSubmitReauthModes.Window)
            throw new ValidationException("authMethod", SalesSubmitReauthRules.SessionNotAllowed);
        return (method, policy);
    }

    /// <summary>
    /// Lote 266 (extraído de SubmitAsync) — verifica al vendedor según el modo (Lote 261): contraseña y MFA, solo contraseña desde la red de confianza, o la verificación
    /// reciente de la sesión (SESSION / BIOMETRIC; si no la hay, 403 aal2_required). Contraseña o código incorrectos = 400 (cuenta para el bloqueo de la cuenta).
    /// </summary>
    public async Task<SubmitConfirmation> VerifySubmitterAsync(string method, (string Mode, int Window) policy, SalesOrderSubmitRequest req, long sessionId, CancellationToken ct)
    {
        var userId = T.RequireUserId();
        // Lote 261: la red de confianza solo cuenta con PASSWORD en TRUSTED_NETWORK (la misma elegibilidad que el inicio de sesión; trae MFA confirmado)
        var trusted = method == SalesSubmitAuth.Password && policy.Mode == SalesSubmitReauthModes.TrustedNetwork
            ? await auth.SalesSubmitTrustedNetworkAsync(sessionId, ct)
            : null;
        var sessionVerified = method != SalesSubmitAuth.Password
            && SalesDraftStepRules.RecentAuth(await SessionVerifiedAtAsync(sessionId, userId, ct), policy.Window, DateTime.UtcNow);
        // Lote 271: con PASSWORD, si ni la compañía ni la membresía exigen MFA, el código no se pide aunque la persona tenga TOTP (SalesSubmitReauthRules.SkipsMfaByPolicy)
        var mfaRequired = method != SalesSubmitAuth.Password || trusted is not null || await auth.SalesSubmitMfaRequiredAsync(ct);
        var hasMfa = trusted is not null || (!mfaRequired && await auth.HasConfirmedMfaAsync(userId, ct));
        var byPolicy = trusted is null && SalesSubmitReauthRules.SkipsMfaByPolicy(hasMfa, mfaRequired);
        switch (SalesSubmitReauthRules.Decide(policy.Mode, method, sessionVerified, hasConfirmedMfa: hasMfa, trustedNetworkMatch: trusted is not null, mfaRequired))
        {
            case SalesSubmitAuthOutcome.PasswordAndMfa: await VerifyPasswordAsync(sessionId, req, ct); break;
            case SalesSubmitAuthOutcome.PasswordOnly: await VerifyPasswordOnlyAsync(req, ct); break;
            case SalesSubmitAuthOutcome.SessionNotAllowed: throw new ValidationException("authMethod", SalesSubmitReauthRules.SessionNotAllowed);
            case SalesSubmitAuthOutcome.StepUpRequired: throw new StepUpRequiredException();
            case SalesSubmitAuthOutcome.Accepted: break;
        }
        return new SubmitConfirmation(method, policy.Mode, trusted?.Name, trusted?.Cidr, byPolicy);
    }

    /// <summary>
    /// Lote 266 (extraído de SubmitAsync) — la bitácora de seguridad del envío: quién, con qué método y modo, desde qué sesión (la IP va en su propia columna del
    /// evento); si se saltó el MFA, por qué y con qué entrada. <paramref name="extra"/> agrega datos (la sincronización sin conexión: offline, capturedAtUtc…).
    /// </summary>
    public async Task WriteSubmitEventAsync(SubmitConfirmation confirmation, Guid publicId, string number, long sessionId, IReadOnlyDictionary<string, object?>? extra, CancellationToken ct)
    {
        var detail = new Dictionary<string, object?>
        {
            ["stage"] = "sales_submit", ["method"] = confirmation.Method, ["mode"] = confirmation.Mode, ["salesOrder"] = publicId, ["number"] = number, ["session"] = sessionId,
        };
        if (confirmation.TrustedNetworkName is not null)
        {
            detail["mfaSkipped"] = "trusted_network";
            detail["network"] = confirmation.TrustedNetworkName;
            detail["cidr"] = confirmation.TrustedNetworkCidr;
        }
        else if (confirmation.MfaSkippedByPolicy) detail["mfaSkipped"] = "company_policy";
        if (extra is not null) foreach (var kv in extra) detail[kv.Key] = kv.Value;
        await security.WriteAsync(SecurityEventTypes.Reauth, SecurityOutcomes.Success, T.RequireUserId(), tenant.TenantId, detail, ct);
    }

    /// <summary>
    /// Lote 261 — qué pedir para confirmar el próximo envío de ESTA sesión, desde la IP de ESTA petición (GET /sales-orders/submit-auth): el modo y la ventana de la compañía,
    /// si la sesión tiene una verificación reciente y hasta cuándo, y si hacen falta la contraseña y el código MFA (SalesSubmitReauthRules.Plan).
    /// </summary>
    public async Task<SalesSubmitAuthDto> GetSubmitAuthAsync(long sessionId, CancellationToken ct)
    {
        var userId = T.RequireUserId();
        var policy = await PolicyAsync(ct);
        var verifiedAt = await SessionVerifiedAtAsync(sessionId, userId, ct);
        var verified = SalesDraftStepRules.RecentAuth(verifiedAt, policy.Window, DateTime.UtcNow);
        var hasMfa = await auth.HasConfirmedMfaAsync(userId, ct);
        var trusted = policy.Mode == SalesSubmitReauthModes.TrustedNetwork && await auth.SalesSubmitTrustedNetworkAsync(sessionId, ct) is not null;
        var mfaRequired = await auth.SalesSubmitMfaRequiredAsync(ct);   // Lote 271
        var plan = SalesSubmitReauthRules.Plan(policy.Mode, verified, hasMfa, trusted, mfaRequired);
        return new SalesSubmitAuthDto(policy.Mode, policy.Window <= 0 ? 30 : policy.Window, verified, verified ? SalesSubmitReauthRules.VerifiedUntil(verifiedAt, policy.Window) : null,
            plan.RequiresPassword, plan.RequiresMfaCode, plan.TrustedNetworkSkipsMfa, plan.BiometricAllowed, plan.SessionAllowed, auth.TrustedNetworkFeatureEnabled, mfaRequired);
    }

    /// <summary>El modo de confirmación del envío y la ventana de reautenticación de la compañía activa (ALWAYS y 30 si no hay compañía).</summary>
    private async Task<(string Mode, int Window)> PolicyAsync(CancellationToken ct)
    {
        if (tenant.TenantId is not int tid) return (SalesSubmitReauthModes.Always, 30);
        var row = await db.Tenants.AsNoTracking().IgnoreQueryFilters().Where(t => t.TenantId == tid)
            .Select(t => new { t.SalesSubmitReauthMode, t.Aal2WindowMinutes }).FirstOrDefaultAsync(ct);
        return row is null ? (SalesSubmitReauthModes.Always, 30) : (SalesSubmitReauthRules.Normalize(row.SalesSubmitReauthMode), row.Aal2WindowMinutes);
    }

    /// <summary>
    /// La verificación AAL2 más reciente de la sesión: la del token (claim aal2) o la guardada en la sesión (RefreshToken.Aal2VerifiedAtUtc), que el envío con contraseña
    /// renueva sin que el cliente tenga que cambiar de token. Solo la sesión viva de la propia persona en esta compañía.
    /// </summary>
    private async Task<DateTime?> SessionVerifiedAtAsync(long sessionId, int userId, CancellationToken ct)
    {
        DateTime? stored = null;
        if (sessionId > 0)
            stored = await db.RefreshTokens.AsNoTracking().IgnoreQueryFilters()
                .Where(t => t.RefreshTokenId == sessionId && t.UserId == userId && t.TenantId == tenant.TenantId && t.RevokedAtUtc == null)
                .Select(t => t.Aal2VerifiedAtUtc).FirstOrDefaultAsync(ct);
        return SalesSubmitReauthRules.Latest(tenant.Aal2VerifiedAtUtc, stored);
    }

    /// <summary>
    /// La contraseña del propio usuario (y su código MFA si tiene uno confirmado), por AuthService.ReauthAsync: el mismo bloqueo por cuenta y la misma bitácora; también renueva la
    /// verificación reciente de la sesión. Contraseña o código incorrectos = 400 (no 401: el cliente del API refrescaría el token y repetiría el intento).
    /// </summary>
    private async Task VerifyPasswordAsync(long sessionId, SalesOrderSubmitRequest req, CancellationToken ct)
    {
        if (string.IsNullOrEmpty(req.Password)) throw new ValidationException("password", SalesDraftStepRules.PasswordRequired);
        try
        {
            await auth.ReauthAsync(sessionId, new ReauthRequest(req.Password, req.MfaCode), ct);
        }
        catch (UnauthorizedException ex) when (ex.Message == SalesDraftStepRules.PasswordWrong)
        {
            throw new ValidationException("password", ex.Message);
        }
        catch (UnauthorizedException ex) when (ex.Message == SalesDraftStepRules.MfaWrong)
        {
            throw new ValidationException("mfaCode", ex.Message);
        }
    }

    /// <summary>
    /// Lote 261 (TRUSTED_NETWORK desde la red de confianza): solo la contraseña, con el mismo bloqueo por cuenta y la misma bitácora; contraseña incorrecta = 400 en password.
    /// No renueva la verificación de la sesión (no hubo código MFA).
    /// </summary>
    private async Task VerifyPasswordOnlyAsync(SalesOrderSubmitRequest req, CancellationToken ct)
    {
        if (string.IsNullOrEmpty(req.Password)) throw new ValidationException("password", SalesDraftStepRules.PasswordRequired);
        try
        {
            await auth.ReauthPasswordOnlyAsync(req.Password, ct);
        }
        catch (UnauthorizedException ex) when (ex.Message == SalesDraftStepRules.PasswordWrong)
        {
            throw new ValidationException("password", ex.Message);
        }
    }

    // ---------------------------------------------------------------- piezas

    private static NotFoundException NotFound() => new("Orden de venta", feminine: true);

    private Task<string?> StatusCodeAsync(int statusCodeId, CancellationToken ct)
        => db.StatusCodes.AsNoTracking().Where(s => s.StatusCodeId == statusCodeId && s.Entity == SalesCodes.StatusDomain).Select(s => (string?)s.InternalCode).FirstOrDefaultAsync(ct);

    private async Task<int> DraftIdAsync(Guid publicId, CancellationToken ct)
    {
        var row = await db.Set<SalesOrder>().AsNoTracking().Where(o => o.PublicId == publicId).Select(o => new { o.SalesOrderId, o.StatusCodeId }).FirstOrDefaultAsync(ct) ?? throw NotFound();
        if (await StatusCodeAsync(row.StatusCodeId, ct) != SalesOrderStatuses.Draft) throw new StatusRuleException(SalesRules.OnlyDraftEditable);
        await SalesAuthQueries.EnsureNotAwaitingAsync(db, row.SalesOrderId, ct);   // Lote 258: esperando autorización por vencido no se edita (409)
        return row.SalesOrderId;
    }

    private async Task MutateDraftAsync(Guid publicId, Action<SalesOrder> change, CancellationToken ct)
    {
        await db.RunInTransactionAsync(async ct2 =>
        {
            var order = await db.Set<SalesOrder>().AsTracking().FirstOrDefaultAsync(o => o.PublicId == publicId, ct2) ?? throw NotFound();
            if (await StatusCodeAsync(order.StatusCodeId, ct2) != SalesOrderStatuses.Draft) throw new StatusRuleException(SalesRules.OnlyDraftEditable);
            await SalesAuthQueries.EnsureNotAwaitingAsync(db, order.SalesOrderId, ct2);   // Lote 258
            change(order);
            await db.SaveGuardedAsync(SalesRules.Concurrency, ct2);
        }, ct);
    }
}
