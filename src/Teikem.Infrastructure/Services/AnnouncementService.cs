using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Common;
using Teikem.Domain.Notifications;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Messaging;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Localization;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Lote 54 — avisos manuales (permiso notifications.send): quien tiene el permiso envía un aviso a personas, a roles o a todos; cada persona lo
/// recibe en su campanita («De Ana») y NO se responde. El historial (Announcement) dice a quién se envió y cuántas personas lo leyeron.
/// - Destinatarios: personas activas de la compañía; un rol = quienes lo tienen hoy; «todos» = todas las personas activas. Sin repetir, y quien
///   envía no se avisa a sí mismo.
/// - Se guarda todo en una transacción y DESPUÉS se empuja en vivo (conexión de la mensajería) a quienes tienen Teikem abierto; a los demás les
///   queda pendiente en la campanita.
/// - Los avisos manuales no se silencian ni se editan ni se borran.
/// - Mensajes bilingües F6 (§6.3 del plan): el aviso puede llevar, además del texto principal, una versión en inglés opcional (TitleEn/TextEn).
///   Lo lee otra persona (§6.4, regla 2): cada destinatario recibe la versión de SU idioma preferido (AspNetUsers.PreferredLang; si no sirve, el de
///   la compañía: la misma cadena que ILanguageResolver.ForUserAsync, leída de una vez para todos). Sin versión en inglés, todos reciben el
///   principal. Se guarda YA en el idioma de cada destinatario en su UserNotification (como el procesador de avisos): la campanita lo lee tal cual.
/// </summary>
public sealed class AnnouncementService(TeikemDbContext db, ITenantContext tenant, MessagingService messaging, IMessageLiveNotifier live, ILanguageResolver languages)
{
    public const int MaxTitleLength = 150;
    public const int MaxBodyLength = 1000;
    public const int MaxPeoplePage = 500;
    public const string LiveEvent = "NoticeReceived";

    public const string TitleRequiredMessage = "Escriba el título del aviso.";
    public const string TitleTooLongMessage = "El título del aviso no puede pasar de 150 caracteres.";
    public const string BodyTooLongMessage = "El texto del aviso no puede pasar de 1000 caracteres.";
    public const string NeedAudienceMessage = "Escoja al menos una persona, un rol o a todos.";
    public const string NobodyMessage = "No hay personas a quienes enviar el aviso.";
    public const string UserNotFoundMessage = "Usuario no encontrado en esta compañía.";
    public const string RoleNotFoundMessage = "Rol no encontrado.";
    // Mensajes bilingües F6: la versión en inglés (opcional)
    public const string TitleEnRequiredMessage = "Escriba el título del aviso en inglés.";
    public const string TitleEnTooLongMessage = "El título del aviso en inglés no puede pasar de 150 caracteres.";
    public const string BodyEnTooLongMessage = "El texto del aviso en inglés no puede pasar de 1000 caracteres.";
    public const string BodyEnRequiredMessage = "Escriba también el texto del aviso en inglés.";
    public const string BodyRequiredForEnMessage = "Escriba también el texto del aviso en español.";

    private TenantContext T => (TenantContext)tenant;

    /// <summary>Personas a las que se puede avisar (activas de la compañía, menos quien pregunta); q = parte del nombre o del correo. Hasta 500 por página, con el total.</summary>
    public async Task<PagedResult<AnnouncementPersonDto>> PeopleAsync(string? q, int skip, int take, CancellationToken ct)
    {
        skip = Math.Max(0, skip);
        take = Math.Clamp(take <= 0 ? 50 : take, 1, MaxPeoplePage);
        var me = T.RequireUserId();
        var members = db.UserTenants.AsNoTracking().Select(m => m.UserId);
        var users = db.Users.AsNoTracking().Where(u => members.Contains(u.Id) && u.IsActive && u.Id != me);
        var term = (q ?? string.Empty).Trim();
        if (term.Length > 0) users = users.Where(u => (u.FullName != null && u.FullName.Contains(term)) || (u.Email != null && u.Email.Contains(term)));
        var total = await users.CountAsync(ct);
        var rows = await users.OrderBy(u => u.FullName ?? u.Email).ThenBy(u => u.Id).Skip(skip).Take(take).Select(u => new { u.Id, u.FullName, u.Email }).ToListAsync(ct);
        return new PagedResult<AnnouncementPersonDto>(rows.Select(r => new AnnouncementPersonDto(r.Id, string.IsNullOrWhiteSpace(r.FullName) ? r.Email ?? $"#{r.Id}" : r.FullName, r.Email ?? string.Empty)).ToList(), total, skip, take);
    }

    /// <summary>Los roles de la compañía con cuántas personas activas tiene cada uno.</summary>
    public Task<IReadOnlyList<MessageRoleDto>> RolesAsync(CancellationToken ct) => messaging.RolesAsync(ct);

    public async Task<AnnouncementDto> SendAsync(AnnouncementRequest req, CancellationToken ct)
    {
        var me = T.RequireUserId();
        var tenantId = T.RequireTenantId();
        var title = (req.Title ?? string.Empty).Trim();
        if (title.Length == 0) throw new ValidationException("title", TitleRequiredMessage);
        if (title.Length > MaxTitleLength) throw new ValidationException("title", TitleTooLongMessage);
        var body = string.IsNullOrWhiteSpace(req.Text) ? null : req.Text.Trim();
        if (body is { Length: > MaxBodyLength }) throw new ValidationException("text", BodyTooLongMessage);
        var (titleEn, bodyEn) = EnglishVersion(req.TitleEn, req.TextEn, body);

        var toAll = req.All == true;
        var userIds = (req.UserIds ?? Array.Empty<int>()).Distinct().ToList();
        var roleIds = (req.RoleIds ?? Array.Empty<int>()).Distinct().ToList();
        if (!toAll && userIds.Count == 0 && roleIds.Count == 0) throw new ValidationException("userIds", NeedAudienceMessage);

        var members = db.UserTenants.AsNoTracking().Select(m => m.UserId);
        var labels = new List<string>();
        HashSet<int> recipients;
        if (toAll)
        {
            recipients = (await db.Users.AsNoTracking().Where(u => members.Contains(u.Id) && u.IsActive && u.Id != me).Select(u => u.Id).ToListAsync(ct)).ToHashSet();
            labels.Add("Todas las personas");
        }
        else
        {
            recipients = new HashSet<int>();
            var roles = await db.AppRoles.AsNoTracking().Where(r => roleIds.Contains(r.RoleId) && r.TenantId == tenantId && r.IsActive).Select(r => new { r.RoleId, r.Name }).ToListAsync(ct);
            if (roles.Count != roleIds.Count) throw new ValidationException("roleIds", RoleNotFoundMessage);
            foreach (var r in roles.OrderBy(r => r.Name)) labels.Add(TemplateNameText.Role(r.Name, T.Lang));   // F5 (K2): la plantilla sin renombrar, en el idioma de quien envía (es quien lee su historial)
            if (roleIds.Count > 0)
            {
                var holders = await db.AppUserRoles.AsNoTracking().Where(ur => roleIds.Contains(ur.RoleId)).Select(ur => ur.UserId).Distinct().ToListAsync(ct);
                foreach (var id in await ActiveAsync(holders, members, ct)) recipients.Add(id);
            }
            if (userIds.Count > 0)
            {
                var named = await db.Users.AsNoTracking().Where(u => userIds.Contains(u.Id) && u.IsActive && members.Contains(u.Id)).Select(u => new { u.Id, u.FullName, u.Email }).ToListAsync(ct);
                if (named.Count != userIds.Count) throw new ValidationException("userIds", UserNotFoundMessage);
                foreach (var u in named.Where(u => u.Id != me).OrderBy(u => u.FullName ?? u.Email)) labels.Add(string.IsNullOrWhiteSpace(u.FullName) ? u.Email ?? $"#{u.Id}" : u.FullName);
                foreach (var u in named) recipients.Add(u.Id);
            }
            recipients.Remove(me);
        }
        if (recipients.Count == 0) throw new ValidationException("userIds", NobodyMessage);

        var sender = await db.Users.AsNoTracking().Where(u => u.Id == me).Select(u => new { u.FullName, u.Email }).SingleAsync(ct);
        var senderName = string.IsNullOrWhiteSpace(sender.FullName) ? sender.Email ?? $"#{me}" : sender.FullName;
        var now = DateTime.UtcNow;
        var ann = new Announcement
        {
            PublicId = Guid.NewGuid(), TenantId = tenantId, Title = title, Body = body, TitleEn = titleEn, BodyEn = bodyEn, SentBy = me, SentAtUtc = now, ToAll = toAll,
            AudienceText = AudienceText(labels), RecipientCount = recipients.Count,
        };
        var langOf = await RecipientLanguagesAsync(recipients, tenantId, titleEn is not null, ct);
        await db.RunInTransactionAsync(async c =>
        {
            db.Announcements.Add(ann);
            await db.SaveChangesAsync(c);
            foreach (var chunk in recipients.OrderBy(i => i).Chunk(500))
            {
                foreach (var uid in chunk)
                {
                    var (t, b) = TextFor(ann, langOf(uid));
                    db.UserNotifications.Add(new UserNotification { TenantId = tenantId, UserId = uid, EventCode = AnnouncementCodes.EventCode, Title = t, Body = b, CreatedAtUtc = now, AnnouncementId = ann.AnnouncementId });
                }
                await db.SaveChangesAsync(c);
            }
        }, ct);
        // en vivo: una sola vez por versión (el adelanto es el título en el idioma de cada quien)
        foreach (var group in recipients.OrderBy(i => i).GroupBy(uid => TextFor(ann, langOf(uid)).Title))
            await live.PushAsync(tenantId, group.ToList(), LiveEvent, new MessageLiveEvent(tenantId, ann.PublicId, null, me, senderName, group.Key, false), ct);
        return new AnnouncementDto(ann.PublicId, ann.Title, ann.Body, senderName, ann.SentAtUtc, ann.ToAll, ann.AudienceText, ann.RecipientCount, 0, ann.TitleEn, ann.BodyEn);
    }

    /// <summary>Los avisos enviados en la compañía, el más reciente primero, con cuántas personas lo leyeron.</summary>
    public async Task<PagedResult<AnnouncementDto>> ListAsync(int skip, int take, CancellationToken ct)
    {
        skip = Math.Max(0, skip);
        take = Math.Clamp(take <= 0 ? 25 : take, 1, 200);
        var total = await db.Announcements.AsNoTracking().CountAsync(ct);
        var page = await db.Announcements.AsNoTracking().OrderByDescending(a => a.AnnouncementId).Skip(skip).Take(take).ToListAsync(ct);
        var ids = page.Select(a => (long?)a.AnnouncementId).ToList();
        var reads = await db.UserNotifications.AsNoTracking().Where(n => ids.Contains(n.AnnouncementId) && n.IsRead).GroupBy(n => n.AnnouncementId!.Value).Select(g => new { Id = g.Key, N = g.Count() }).ToListAsync(ct);
        var senderIds = page.Select(a => a.SentBy).Distinct().ToList();
        var names = (await db.Users.AsNoTracking().Where(u => senderIds.Contains(u.Id)).Select(u => new { u.Id, u.FullName, u.Email }).ToListAsync(ct))
            .ToDictionary(u => u.Id, u => string.IsNullOrWhiteSpace(u.FullName) ? u.Email ?? $"#{u.Id}" : u.FullName);
        return new PagedResult<AnnouncementDto>(page.Select(a => new AnnouncementDto(a.PublicId, a.Title, a.Body, names.GetValueOrDefault(a.SentBy, string.Empty), a.SentAtUtc, a.ToAll, a.AudienceText, a.RecipientCount,
            reads.FirstOrDefault(r => r.Id == a.AnnouncementId)?.N ?? 0, a.TitleEn, a.BodyEn)).ToList(), total, skip, take);
    }

    /// <summary>
    /// Mensajes bilingües F6: valida y limpia la versión en inglés. Sin título ni texto en inglés → (null, null): todos reciben el principal.
    /// Con versión en inglés, las dos versiones dicen lo mismo: texto en inglés sin título → «Escriba el título del aviso en inglés.»; el principal con
    /// texto y el inglés sin él (o al revés) → pide el que falta. Mismos límites de largo que el principal.
    /// </summary>
    public static (string? TitleEn, string? BodyEn) EnglishVersion(string? titleEn, string? textEn, string? body)
    {
        var t = string.IsNullOrWhiteSpace(titleEn) ? null : titleEn.Trim();
        var b = string.IsNullOrWhiteSpace(textEn) ? null : textEn.Trim();
        if (t is { Length: > MaxTitleLength }) throw new ValidationException("titleEn", TitleEnTooLongMessage);
        if (b is { Length: > MaxBodyLength }) throw new ValidationException("textEn", BodyEnTooLongMessage);
        if (t is null && b is not null) throw new ValidationException("titleEn", TitleEnRequiredMessage);
        if (t is null) return (null, null);
        if (body is not null && b is null) throw new ValidationException("textEn", BodyEnRequiredMessage);
        if (body is null && b is not null) throw new ValidationException("text", BodyRequiredForEnMessage);
        return (t, b);
    }

    /// <summary>Mensajes bilingües F6: el título y el texto que recibe quien lee en <paramref name="lang"/>: el inglés si el aviso lo tiene y la persona lee en inglés; si no, el principal.</summary>
    public static (string Title, string? Body) TextFor(Announcement a, string lang)
        => lang == PreferredLanguageRules.English && !string.IsNullOrWhiteSpace(a.TitleEn) ? (a.TitleEn!, a.BodyEn) : (a.Title, a.Body);

    /// <summary>
    /// El idioma de cada destinatario (regla 2 de §6.4): su PreferredLang; si no es «es»/«en», el de la compañía; si no, «es». Es la cadena de
    /// ILanguageResolver.ForUserAsync(uid, tenantId), leída en UNA consulta para todos (un aviso «a todos» puede tener cientos de personas). Si el aviso
    /// no tiene versión en inglés no hace falta leer nada: todos reciben el principal.
    /// </summary>
    private async Task<Func<int, string>> RecipientLanguagesAsync(IReadOnlyCollection<int> recipients, int tenantId, bool bilingual, CancellationToken ct)
    {
        if (!bilingual) return _ => PreferredLanguageRules.Spanish;
        var companyLang = await languages.ForTenantAsync(tenantId, ct);
        var ids = recipients.ToList();
        var own = (await db.Users.AsNoTracking().Where(u => ids.Contains(u.Id)).Select(u => new { u.Id, u.PreferredLang }).ToListAsync(ct))
            .ToDictionary(u => u.Id, u => u.PreferredLang);
        return uid => PreferredLanguageRules.Pick(own.GetValueOrDefault(uid), companyLang);
    }

    /// <summary>«Gerencia, Ana Rivera, Luis Casado, +4»: hasta 3 nombres y cuántos más; nunca más de 300 caracteres.</summary>
    public static string AudienceText(IReadOnlyList<string> labels)
    {
        if (labels.Count == 0) return "—";
        var text = labels.Count <= 3 ? string.Join(", ", labels) : $"{string.Join(", ", labels.Take(3))}, +{labels.Count - 3}";
        return text.Length <= 300 ? text : text[..299] + "…";
    }

    private async Task<List<int>> ActiveAsync(IReadOnlyCollection<int> ids, IQueryable<int> members, CancellationToken ct)
        => ids.Count == 0 ? new List<int>() : await db.Users.AsNoTracking().Where(u => ids.Contains(u.Id) && u.IsActive && members.Contains(u.Id)).Select(u => u.Id).ToListAsync(ct);
}
