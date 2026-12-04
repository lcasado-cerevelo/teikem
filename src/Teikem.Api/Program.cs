using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi.Models;
using Teikem.Api.Auth;
using Teikem.Api.Middleware;
using Teikem.Infrastructure;
using Teikem.Infrastructure.Migration;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;

var builder = WebApplication.CreateBuilder(args);

// Lote 10: appsettings.{Entorno}.local.json (en .gitignore, opcional) sobreescribe valores de la máquina, como la cadena
// ConnectionStrings:LegacyMswm del importador. Se inserta justo después de los appsettings versionados para que las variables
// de entorno y la línea de comandos sigan teniendo prioridad.
{
    var sources = builder.Configuration.Sources;
    var lastJson = sources.OfType<Microsoft.Extensions.Configuration.Json.JsonConfigurationSource>().LastOrDefault();
    var localJson = new Microsoft.Extensions.Configuration.Json.JsonConfigurationSource
    {
        Path = $"appsettings.{builder.Environment.EnvironmentName}.local.json",
        Optional = true,
        ReloadOnChange = false,
        FileProvider = builder.Environment.ContentRootFileProvider,
    };
    sources.Insert(lastJson is null ? sources.Count : sources.IndexOf(lastJson) + 1, localJson);
}

builder.Services.AddTeikemInfrastructure(builder.Configuration);
// Lote 53: conexión en vivo de la mensajería (SignalR); reemplaza el empuje nulo de la infraestructura.
builder.Services.AddSignalR();
builder.Services.AddSingleton<Teikem.Infrastructure.Messaging.IMessageLiveNotifier, Teikem.Api.Messaging.HubMessageLiveNotifier>();

builder.Services.AddControllers().AddJsonOptions(o =>
{
    o.JsonSerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull;
    o.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter());
}).AddTeikemProblemResponses();   // plan de mensajes bilingües (F1): 400 de validación de modelo con el formato del API y traducido
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(o =>
{
    o.SwaggerDoc("v1", new OpenApiInfo { Title = "Teikem API", Version = "v1", Description = "Plataforma de logística multi-tenant — Lotes 1 a 6." });
    o.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme { Type = SecuritySchemeType.Http, Scheme = "bearer", BearerFormat = "JWT", In = ParameterLocation.Header, Name = "Authorization" });
    o.AddSecurityRequirement(new OpenApiSecurityRequirement
    {
        { new OpenApiSecurityScheme { Reference = new OpenApiReference { Type = ReferenceType.SecurityScheme, Id = "Bearer" } }, Array.Empty<string>() }
    });
});
builder.Services.AddHttpContextAccessor();
// Lote 8A: limitador de intentos de los endpoints anónimos del aparato (enroll, device/users, device/login, heartbeat).
builder.Services.AddDeviceRateLimiting(builder.Configuration);
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p
    .WithOrigins(builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? Array.Empty<string>())
    // En desarrollo, la web y los portales de Expo salen en el puerto que esté libre (5173, 8081, 8083…): se acepta cualquier puerto de localhost. En producción solo lo configurado.
    .SetIsOriginAllowed(origin => (builder.Environment.IsDevelopment() && Uri.TryCreate(origin, UriKind.Absolute, out var u) && u.IsLoopback)
        || (builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? Array.Empty<string>()).Contains(origin, StringComparer.OrdinalIgnoreCase))
    .AllowAnyHeader().AllowAnyMethod().WithExposedHeaders(TenantContextMiddleware.CorrelationHeader, Teikem.Domain.Security.IdempotencyRules.ReplayedHeader, "Content-Disposition")   // Content-Disposition: la web (otro origen) lee el nombre del archivo que manda el servidor en el idioma de la pantalla (mensajes bilingües F3)
    ));

// --- Autenticación JWT (access tokens cortos; el SecurityStamp invalida tokens vivos) ---
var jwtKey = builder.Configuration["Jwt:SigningKey"] ?? throw new InvalidOperationException("Falta Jwt:SigningKey.");
// En producción no se arranca con la llave de desarrollo del repositorio (cualquiera podría firmar sesiones): hay que definir
// Jwt__SigningKey (deploy/install.sh la genera).
if (builder.Environment.IsProduction() && jwtKey.StartsWith("dev-only", StringComparison.Ordinal))
    throw new InvalidOperationException("Jwt:SigningKey es la llave de desarrollo; defina Jwt__SigningKey con una llave propia antes de arrancar en Producción.");
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o =>
{
    o.MapInboundClaims = false;
    o.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = true, ValidIssuer = builder.Configuration["Jwt:Issuer"],
        ValidateAudience = true, ValidAudience = builder.Configuration["Jwt:Audience"],
        ValidateIssuerSigningKey = true, IssuerSigningKey = new SymmetricSecurityKey(System.Text.Encoding.UTF8.GetBytes(jwtKey)),
        ValidateLifetime = true, ClockSkew = TimeSpan.FromSeconds(30),
    };
    o.Events = new JwtBearerEvents
    {
        // Lote 53: los WebSockets no mandan cabeceras; para el hub en vivo el token viaja en el query «access_token».
        OnMessageReceived = ctx =>
        {
            var token = ctx.Request.Query["access_token"];
            if (!string.IsNullOrEmpty(token) && ctx.HttpContext.Request.Path.StartsWithSegments("/hubs")) ctx.Token = token;
            return Task.CompletedTask;
        },
        OnTokenValidated = async ctx =>
        {
            // El SecurityStamp de Identity invalida access tokens vivos (logout global, cambio de contraseña, desactivación).
            var sub = ctx.Principal?.FindFirst(TeikemClaims.Subject)?.Value;
            var ss = ctx.Principal?.FindFirst(TeikemClaims.SecurityStamp)?.Value;
            if (!int.TryParse(sub, out var userId) || ss is null) { ctx.Fail("token inválido"); return; }
            var cache = ctx.HttpContext.RequestServices.GetRequiredService<IMemoryCache>();
            var current = await cache.GetOrCreateAsync(JwtTokenService.StampCacheKey(userId), async e =>
            {
                e.AbsoluteExpirationRelativeToNow = TimeSpan.FromSeconds(60);
                var db = ctx.HttpContext.RequestServices.GetRequiredService<TeikemDbContext>();
                var u = await db.Users.AsNoTracking().Where(x => x.Id == userId).Select(x => new { x.SecurityStamp, x.IsActive }).FirstOrDefaultAsync();
                return u is null || !u.IsActive ? null : JwtTokenService.StampHash(u.SecurityStamp);
            });
            if (current is null || current != ss) { ctx.Fail("sesión invalidada"); return; }
            // Lote 8A: un token de aparato (claim `did`) deja de servir en cuanto el aparato se desactiva, y los emitidos antes
            // del sello de sesiones del aparato (baja, reactivación o registro) no reviven al reactivarlo (caché de 60 s que
            // DeviceService borra en esos tres casos; en otras instancias el retraso máximo es ese TTL).
            if (ctx.Principal?.FindFirst(DeviceClaims.DeviceId)?.Value is string didRaw)
            {
                if (!Guid.TryParse(didRaw, out var did)) { ctx.Fail("token inválido"); return; }
                var device = await cache.GetOrCreateAsync(DeviceClaims.ActiveCacheKey(did), async e =>
                {
                    e.AbsoluteExpirationRelativeToNow = TimeSpan.FromSeconds(60);
                    var db = ctx.HttpContext.RequestServices.GetRequiredService<TeikemDbContext>();
                    return await db.Set<Teikem.Domain.Entities.UserDevice>().IgnoreQueryFilters().AsNoTracking()
                        .Where(d => d.PublicId == did).Select(d => new DeviceTokenState(d.IsActive, d.SessionsNotBeforeUtc)).FirstOrDefaultAsync();
                });
                if (device is not { IsActive: true }) { ctx.Fail("aparato desactivado"); return; }
                long? iat = long.TryParse(ctx.Principal.FindFirst(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Iat)?.Value,
                    System.Globalization.NumberStyles.Integer, System.Globalization.CultureInfo.InvariantCulture, out var iatValue) ? iatValue : null;
                if (DeviceClaims.IssuedBeforeSessionsCutoff(iat, device.SessionsNotBeforeUtc)) ctx.Fail("sesión del aparato cerrada");
            }
        },
    };
});

builder.Services.AddSingleton<IAuthorizationPolicyProvider, PermissionPolicyProvider>();
builder.Services.AddScoped<IAuthorizationHandler, PermissionHandler>();
builder.Services.AddSingleton<IAuthorizationHandler, AccessTokenHandler>();
builder.Services.AddSingleton<IAuthorizationHandler, MfaChallengeHandler>();
// Plan de mensajes bilingües (F1): los 401/403 de la autorización llevan el ProblemDetails de siempre, en el idioma de la petición.
builder.Services.AddSingleton<Microsoft.AspNetCore.Authorization.IAuthorizationMiddlewareResultHandler, ProblemAuthorizationResultHandler>();
builder.Services.AddAuthorization(o =>
{
    o.DefaultPolicy = new AuthorizationPolicyBuilder().RequireAuthenticatedUser().AddRequirements(new AccessTokenRequirement()).Build();
    o.AddPolicy(Policies.MfaChallenge, p => p.RequireAuthenticatedUser().AddRequirements(new MfaChallengeRequirement()));
    o.AddPolicy(Policies.AccessOrMfa, p => p.RequireAuthenticatedUser());
    o.AddPolicy(Policies.PlatformAdmin, p => p.RequireAuthenticatedUser().AddRequirements(new AccessTokenRequirement()).RequireClaim(TeikemClaims.PlatformAdmin, "1"));
});

var app = builder.Build();

// --- Modo CLI: `dotnet run -- db-init` crea la BD, corre los dos scripts SQL de Diseño/ y los seeders ---
if (args.Contains("db-init", StringComparer.OrdinalIgnoreCase))
{
    await app.Services.GetRequiredService<DatabaseInitializer>().RunAsync();
    return;
}
// --- Modo CLI: `dotnet Teikem.Api.dll db-update [--dry-run] [--comparar-esquema]` actualiza una base YA CREADA (staging/producción) a la versión actual
// sin borrar nada: agrega lo que falta del esquema y corre el seed y los seeders. Salida: 0 bien, 1 error, 2 quedó algo por revisar. ---
if (args.Contains("db-update", StringComparer.OrdinalIgnoreCase))
{
    try
    {
        Environment.ExitCode = await app.Services.GetRequiredService<DatabaseInitializer>().UpdateAsync(args.Contains("--dry-run", StringComparer.OrdinalIgnoreCase), args.Contains("--comparar-esquema", StringComparer.OrdinalIgnoreCase));
    }
    catch (Exception ex)
    {
        Console.Error.WriteLine($"db-update FALLÓ (la base no quedó a medias: los cambios de esquema van en una transacción): {ex.Message}");
        Environment.ExitCode = 1;
    }
    return;
}
// --- Modo CLI (Lote 10): `dotnet run -- db-reset --yes [--allow-remote]` borra la base de ConnectionStrings:Teikem y la vuelve a
// inicializar como db-init sobre servidor limpio (para repetir la migración desde cero). Nunca toca MSWM*. ---
if (args.Contains(DbResetRules.Verb, StringComparer.OrdinalIgnoreCase))
{
    // Producción desde 2026-10-09: recrear la base solo se permite en desarrollo (nunca en un sitio instalado/producción).
    if (!app.Environment.IsDevelopment())
    {
        Console.Error.WriteLine(DbResetRules.NotDevelopmentRefused);
        Environment.ExitCode = DbResetRules.ExitRefused;
        return;
    }
    var teikemCs = app.Configuration.GetConnectionString("Teikem");
    var csb = string.IsNullOrWhiteSpace(teikemCs) ? null : new Microsoft.Data.SqlClient.SqlConnectionStringBuilder(teikemCs);
    var decision = DbResetRules.Decide(args, csb?.DataSource, csb?.InitialCatalog);
    if (!decision.Ok)
    {
        Console.Error.WriteLine(decision.Message);
        Environment.ExitCode = decision.ExitCode;
        return;
    }
    Console.WriteLine($"db-reset: borrando y reinicializando la base '{csb!.InitialCatalog}' en '{csb.DataSource}'.");
    await app.Services.GetRequiredService<DatabaseInitializer>().ResetAsync();
    return;
}

// --- Modo CLI (Lote 10): `dotnet run -- import-legacy <config.json> [--dry-run] [--update]` migra QuickBooks + WMS MSWM a una compañía ---
if (args.Contains(LegacyImportRunner.Verb, StringComparer.OrdinalIgnoreCase))
{
    Environment.ExitCode = await app.Services.GetRequiredService<LegacyImportRunner>().RunAsync(args);
    return;
}
// --- Modo CLI (2026-10-18): `dotnet run -- import-colavora <config.json> [--dry-run] [--solo …] [--desde N] [--hasta N]` migra una compañía de Colavora Courier ---
if (args.Contains(Teikem.Infrastructure.Migration.Colavora.ColavoraImportRunner.Verb, StringComparer.OrdinalIgnoreCase))
{
    Environment.ExitCode = await app.Services.GetRequiredService<Teikem.Infrastructure.Migration.Colavora.ColavoraImportRunner>().RunAsync(args);
    return;
}
// --- Modo CLI (Lote 238): `dotnet run -- import-sales-history <config.json> [--dry-run]` importa el historial de ventas y compras de QuickBooks a una compañía ---
if (args.Contains(SalesHistoryImportRunner.Verb, StringComparer.OrdinalIgnoreCase))
{
    Environment.ExitCode = await app.Services.GetRequiredService<SalesHistoryImportRunner>().RunAsync(args);
    return;
}
if (app.Configuration.GetValue<bool>("Database:InitOnStartup"))
    await app.Services.GetRequiredService<DatabaseInitializer>().RunAsync();

// --- Despliegue en IIS (2026-10-01): la web compilada va en wwwroot junto al API y el mismo sitio sirve las dos (sin CORS) ---
// Hosting:RedirectToHttps (lo activa el instalador cuando ya hay certificado): http -> https con 308, salvo el desafío de
// Let's Encrypt (/.well-known/acme-challenge), que debe responder por http.
if (app.Configuration.GetValue<bool>("Hosting:RedirectToHttps"))
{
    app.Use(async (ctx, next) =>
    {
        if (!ctx.Request.IsHttps && !ctx.Request.Path.StartsWithSegments("/.well-known/acme-challenge"))
        {
            ctx.Response.StatusCode = StatusCodes.Status308PermanentRedirect;
            ctx.Response.Headers.Location = $"https://{ctx.Request.Host.Host}{ctx.Request.PathBase}{ctx.Request.Path}{ctx.Request.QueryString}";
            return;
        }
        await next();
    });
    app.UseHsts();
}
var webRoot = app.Environment.WebRootPath;
var hasWeb = webRoot is not null && File.Exists(Path.Combine(webRoot, "index.html"));
// 2026-10-19: la página de descargas del ambiente de test (wwwroot/descargas) sirve los APK de las apps; Kestrel no conoce .apk de fábrica.
var contentTypes = new Microsoft.AspNetCore.StaticFiles.FileExtensionContentTypeProvider();
contentTypes.Mappings[".apk"] = "application/vnd.android.package-archive";
var staticOptions = new StaticFileOptions
{
    ContentTypeProvider = contentTypes,
    OnPrepareResponse = ctx =>
    {
        // Los archivos de /assets llevan hash en el nombre (se pueden guardar un año); index.html nunca, para ver las versiones nuevas.
        var path = ctx.Context.Request.Path;
        ctx.Context.Response.Headers.CacheControl = path.StartsWithSegments("/assets") ? "public, max-age=31536000, immutable" : "no-cache";
    },
};
if (hasWeb)
{
    app.UseDefaultFiles();
    app.UseStaticFiles(staticOptions);
}
// El enrutamiento va DESPUÉS de los archivos estáticos: con la ruta comodín de la web ya elegida, el middleware de archivos
// estáticos no sirve nada (todo caía en index.html). Llamarlo aquí evita que WebApplication lo agregue al principio.
app.UseRouting();

app.UseMiddleware<ExceptionHandlingMiddleware>();
if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}
app.UseCors();
app.UseRateLimiter();
app.UseAuthentication();
app.UseMiddleware<TenantContextMiddleware>();
app.UseMiddleware<ApiKeyAccessMiddleware>();   // Lote 135: una llave de API solo usa las rutas de sus alcances, con límite de uso y bitácora
app.UseMiddleware<PortalScopeMiddleware>();   // Lote 101: el portal no entra a las rutas del staff ni el staff a las del portal
app.UseMiddleware<LegalAcceptanceMiddleware>();   // Lote 99: sin aceptar el documento legal vigente, 403 'legal_acceptance_required'
app.UseAuthorization();
// Lote 8A: Idempotency-Key en escrituras autenticadas (después de autenticación, TenantContext y autorización).
app.UseMiddleware<IdempotencyMiddleware>();
app.MapControllers();
app.MapHub<Teikem.Api.Messaging.MessagesHub>("/hubs/messages");   // Lote 53
// environment (2026-10-12): etiqueta del ambiente (Hosting:EnvironmentLabel, p. ej. "STAGING"; null en producción). La web la lee para mostrar su cinta.
var environmentLabel = string.IsNullOrWhiteSpace(app.Configuration["Hosting:EnvironmentLabel"]) ? null : app.Configuration["Hosting:EnvironmentLabel"]!.Trim();
// database: nombre (solo el nombre, sin servidor ni credenciales) de la base a la que está conectado este sitio; SOLO en ambientes con etiqueta
// (staging), para que la cinta de la web muestre contra qué base se trabaja. En producción es null: /health es anónimo y no la expone.
string? environmentDatabase = null;
if (environmentLabel is not null)
{
    try
    {
        var catalog = new Microsoft.Data.SqlClient.SqlConnectionStringBuilder(app.Configuration.GetConnectionString("Teikem")).InitialCatalog;
        environmentDatabase = string.IsNullOrWhiteSpace(catalog) ? null : catalog;
    }
    catch { /* cadena de conexión ilegible: sin nombre */ }
}
app.MapGet("/health", () => Results.Ok(new { status = "ok", utc = DateTime.UtcNow, environment = environmentLabel, database = environmentDatabase })).AllowAnonymous();
// La web es una aplicación de una sola página: cualquier ruta que no sea del API cae en index.html.
if (hasWeb) app.MapFallbackToFile("{*path:regex(^(?!api/|health).*$)}", "index.html", staticOptions);

app.Run();

namespace Teikem.Api.Auth
{
    public static class Policies
    {
        public const string MfaChallenge = "MfaChallenge";
        public const string AccessOrMfa = "AccessOrMfa";
        public const string PlatformAdmin = "PlatformAdmin";
    }
}
