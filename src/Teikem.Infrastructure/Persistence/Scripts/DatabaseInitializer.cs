using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Teikem.Infrastructure.Seeding;

namespace Teikem.Infrastructure.Persistence.Scripts;

/// <summary>
/// Orquesta la inicialización de la BD respetando la convención del README de Diseño (la BD se entrega SEPARADA del API
/// y hay UN SOLO set de scripts):
///   1. Diseño/logistica-db-estructura.sql            (estructura completa, incl. Identity; se aplica una sola vez por hash)
///   2. Diseño/logistica-db-seed.sql                  (seed idempotente)
///   3. Diseño/logistica-db-update.sql                (cambios posteriores a producción: estructura Y datos en un solo archivo idempotente; se reaplica si cambia su hash)
///   4. Seeders de código: permisos (siempre) y tenant demo (opcional).
/// CONGELADOS desde la puesta en producción (2026-10-09): los scripts 1 y 2 NO se editan jamás (los protege FrozenSqlTests); todo cambio
/// de estructura o de datos va como sección nueva al final de Diseño/logistica-db-update.sql.
/// </summary>
public sealed class DatabaseInitializer(IServiceProvider services, IConfiguration config, ILogger<DatabaseInitializer> logger)
{
    public async Task RunAsync(CancellationToken ct = default)
    {
        var connectionString = config.GetConnectionString("Teikem")
            ?? throw new InvalidOperationException("Falta ConnectionStrings:Teikem.");
        var root = ResolveRepoRoot(config["Database:RepoRoot"]);
        var designDir = Path.Combine(root, config["Database:DesignFolder"] ?? "Diseño");
        logger.LogInformation("Raíz del repo: {Root}", root);

        var runner = new SqlScriptRunner(connectionString, logger);
        await runner.EnsureDatabaseAsync(ct);

        var scripts = new List<SqlScript>
        {
            new("logistica-db-estructura.sql", Path.Combine(designDir, "logistica-db-estructura.sql")),
            new("logistica-db-seed.sql", Path.Combine(designDir, "logistica-db-seed.sql")),
        };
        scripts.Add(UpdateScript(designDir));
        await runner.ApplyAsync(scripts, ct);
        await RunCodeSeedersAsync(ct);
        logger.LogInformation("Inicialización de BD completada.");
    }

    /// <summary>
    /// Cambios posteriores a la puesta en producción: Diseño/logistica-db-update.sql, UN solo archivo con estructura y datos, idempotente (se puede correr
    /// cuantas veces haga falta). Corre después de estructura y seed; el runner lo vuelve a aplicar cuando cambia su contenido (hash).
    /// </summary>
    public static SqlScript UpdateScript(string designDir)
    {
        var path = Path.Combine(designDir, "logistica-db-update.sql");
        if (!File.Exists(path)) throw new FileNotFoundException($"Script SQL no encontrado: {path}");
        return new SqlScript("logistica-db-update.sql", path);
    }

    private async Task RunCodeSeedersAsync(CancellationToken ct)
    {
        using var scope = services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<PermissionSeeder>().SeedAsync(ct);
        if (config.GetValue<bool>("Seed:Demo:Enabled"))
            await scope.ServiceProvider.GetRequiredService<DemoTenantSeeder>().SeedAsync(ct);
    }

    /// <summary>
    /// db-update (2026-10-06, actualización de staging/producción): lleva una base YA CREADA a la versión actual sin borrarla.
    ///   1. Esquema: lo que falta según el script de estructura (SchemaSync; tablas, columnas, claves, índices, checks, FKs, vistas).
    ///   2. Datos de referencia: el seed idempotente y los seeders de código (permisos).
    /// Si la base no existe o está vacía equivale a db-init. Con dryRun solo muestra el plan (no cambia la base real). Devuelve el
    /// código de salida: 0 bien (también «nada que hacer»), 2 si quedaron diferencias que exigen revisión manual (se aplicó el resto).
    /// </summary>
    public async Task<int> UpdateAsync(bool dryRun, bool compareSchema = false, CancellationToken ct = default)
    {
        var connectionString = config.GetConnectionString("Teikem")
            ?? throw new InvalidOperationException("Falta ConnectionStrings:Teikem.");
        var root = ResolveRepoRoot(config["Database:RepoRoot"]);
        var designDir = Path.Combine(root, config["Database:DesignFolder"] ?? "Diseño");
        var structure = new SqlScript("logistica-db-estructura.sql", Path.Combine(designDir, "logistica-db-estructura.sql"));
        var seed = new SqlScript("logistica-db-seed.sql", Path.Combine(designDir, "logistica-db-seed.sql"));
        foreach (var s in new[] { structure, seed })
            if (!File.Exists(s.Path)) throw new FileNotFoundException($"Script SQL no encontrado: {s.Path}");

        var runner = new SqlScriptRunner(connectionString, logger);
        await runner.EnsureDatabaseAsync(ct);
        if (!await runner.TableExistsAsync("dbo.Tenant", ct))
        {
            if (dryRun) { Console.WriteLine("db-update (simulación): la base está vacía; db-update la crearía completa como db-init."); return 0; }
            Console.WriteLine("db-update: la base está vacía; se crea completa (como db-init).");
            await RunAsync(ct);
            return 0;
        }

        // 2026-12-04 (pedido de Luis): db-update NO crea ninguna base temporal ni toca master: el usuario de la base de producción o de test es de UNA
        // sola base y no tiene (ni debe tener) permiso de crear bases. Todo cambio de estructura y de datos posterior a la estructura congelada vive en
        // Diseño/logistica-db-update.sql (idempotente), que es lo que se aplica. La comparación de esquema contra una base temporal queda solo como
        // opción manual de desarrollo (--comparar-esquema), nunca por omisión.
        var sync = new SchemaSync(connectionString, logger);
        SchemaDiffResult plan = new();
        if (!dryRun) await runner.ApplyAsync([UpdateScript(designDir)], ct);
        if (compareSchema)
        {
            // Orden (2026-10-21): el update.sql va PRIMERO (sus secciones agregan columnas NOT NULL por pasos); el diff después solo completa lo que no cubra.
            plan = await sync.PlanAsync(structure.Path, [seed, UpdateScript(designDir)], ct);
            Console.WriteLine($"db-update: {plan.Changes.Count} cambio(s) de esquema por aplicar (comparación con una base temporal, a petición).");
            foreach (var c in plan.Changes) Console.WriteLine($"  + {c.Description}");
            foreach (var w in plan.Warnings) Console.WriteLine($"  ! REVISAR A MANO: {w}");
            if (plan.Extras.Count > 0)
                Console.WriteLine($"  (en la base y ya no en el script, se dejan como están: {string.Join("; ", plan.Extras.Take(15))}{(plan.Extras.Count > 15 ? $"; y {plan.Extras.Count - 15} más" : "")})");
        }
        else
            Console.WriteLine("db-update: se aplican logistica-db-update.sql (estructura y datos posteriores a la congelada), el seed y los seeders de código; no se crea ninguna base temporal.");
        if (dryRun)
        {
            Console.WriteLine("db-update (simulación): no se cambió nada.");
            if (config.GetValue<bool>("Database:ShowSql")) foreach (var c in plan.Changes) Console.WriteLine($"-- {c.Description}" + Environment.NewLine + $"{c.Sql};" + Environment.NewLine + "GO");
            return plan.Warnings.Count > 0 ? 2 : 0;
        }

        if (plan.Changes.Count > 0) await sync.ApplyAsync(plan.Changes, ct);
        await runner.MarkAppliedAsync(structure, ct);
        await runner.ApplyAsync([seed, UpdateScript(designDir)], ct);
        await RunCodeSeedersAsync(ct);
        Console.WriteLine(plan.Warnings.Count > 0
            ? "db-update: terminado, con diferencias que debe revisar a mano (arriba)."
            : "db-update: base de datos al día.");
        return plan.Warnings.Count > 0 ? 2 : 0;
    }

    /// <summary>
    /// Lote 10 (db-reset, pedido de Luis 2026-09-29): borra la base de ConnectionStrings:Teikem y la vuelve a crear con RunAsync
    /// (estructura, seed y seeders), es decir, la deja exactamente como un db-init sobre un servidor limpio. Las reglas de
    /// seguridad (--yes, servidor local, nunca MSWM*) las aplica quien llama (DbResetRules) antes de llegar aquí.
    /// </summary>
    public async Task ResetAsync(CancellationToken ct = default)
    {
        var connectionString = config.GetConnectionString("Teikem")
            ?? throw new InvalidOperationException("Falta ConnectionStrings:Teikem.");
        var runner = new SqlScriptRunner(connectionString, logger);
        await runner.DropDatabaseAsync(ct);
        await RunAsync(ct);
        logger.LogInformation("Base de datos recreada en blanco e inicializada.");
    }

    /// <summary>Sube desde el directorio de ejecución hasta encontrar Teikem.sln (o usa la ruta configurada).</summary>
    public static string ResolveRepoRoot(string? configured)
    {
        if (!string.IsNullOrWhiteSpace(configured)) return Path.GetFullPath(configured);
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null)
        {
            if (File.Exists(Path.Combine(dir.FullName, "Teikem.sln"))) return dir.FullName;
            dir = dir.Parent;
        }
        dir = new DirectoryInfo(Directory.GetCurrentDirectory());
        while (dir is not null)
        {
            if (File.Exists(Path.Combine(dir.FullName, "Teikem.sln"))) return dir.FullName;
            dir = dir.Parent;
        }
        throw new InvalidOperationException("No se encontró la raíz del repositorio (Teikem.sln). Configure Database:RepoRoot.");
    }
}
