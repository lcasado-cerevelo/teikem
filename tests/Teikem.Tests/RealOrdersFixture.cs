using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging.Abstractions;
using Teikem.Domain.Catalogs;
using Teikem.Domain.Clients;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Domain.Identity;
using Teikem.Domain.Sales;
using Teikem.Domain.Tenancy;
using Teikem.Domain.Wms;
using Teikem.Infrastructure;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Persistence.Interceptors;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Seeding;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 249 (pruebas que faltaban) — una base de SQL Server REAL con la estructura, el seed y el update de producción (los tres scripts de Diseño/, con sus FK,
/// CHECK e índices únicos filtrados) y el DI REAL de la infraestructura (AddTeikemInfrastructure): cada «petición» es un scope con su propio DbContext, su propio
/// TenantContext y los servicios de verdad (SalesOrderService, SalesOrderChangeService, PickBatchService, PickGroupService, BillingService…, con el interceptor de
/// inventario). Es la única forma de probar de forma determinista las carreras (dos peticiones a la vez), la atomicidad (la transacción real que deshace) y las
/// consultas que solo se probaron en memoria. Se omite sin TEIKEM_TEST_SQLSERVER. La base (Teikem_l249real_&lt;guid&gt;) es desechable y se borra al terminar.
/// Nunca corre correo: no se levanta ningún proceso de cola ni se configura Brevo (el publicador real solo escribe la bandeja de salida en la base).
/// </summary>
public sealed class RealOrdersFixture : IAsyncLifetime
{
    public string? ConnectionString { get; private set; }
    private string? _database;
    private ServiceProvider? _provider;
    private int _seq;

    public async Task InitializeAsync()
    {
        var server = Environment.GetEnvironmentVariable(TenantIsolationSqlServerFixture.EnvVar);
        if (string.IsNullOrWhiteSpace(server)) return;
        _database = "Teikem_l249real_" + Guid.NewGuid().ToString("N")[..12];
        ConnectionString = new SqlConnectionStringBuilder(server) { InitialCatalog = _database }.ConnectionString;
        try
        {
            var design = Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño");
            var runner = new SqlScriptRunner(ConnectionString, NullLogger.Instance);
            await runner.EnsureDatabaseAsync();
            await runner.ApplyAsync(new List<SqlScript>
            {
                new("logistica-db-estructura.sql", Path.Combine(design, "logistica-db-estructura.sql")),
                new("logistica-db-seed.sql", Path.Combine(design, "logistica-db-seed.sql")),
                DatabaseInitializer.UpdateScript(design),
            });

            var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:Teikem"] = ConnectionString,
                ["Jwt:Issuer"] = "pruebas", ["Jwt:Audience"] = "pruebas", ["Jwt:SigningKey"] = new string('k', 48),
            }).Build();
            var services = new ServiceCollection();
            services.AddLogging();
            services.AddSingleton<IConfiguration>(config);
            services.AddTeikemInfrastructure(config);
            // la compuerta de carreras: el mismo DbContext de producción con un interceptor más (por scope), que no hace nada sin reglas
            services.RemoveAll<DbContextOptions<TeikemDbContext>>();
            services.RemoveAll<DbContextOptions>();
            services.AddScoped<RaceGate>();
            services.AddScoped<RaceGateInterceptor>();
            services.AddDbContext<TeikemDbContext>((sp, options) =>
            {
                options.UseSqlServer(ConnectionString, sql => { sql.EnableRetryOnFailure(3); sql.CommandTimeout(60); });
                options.AddInterceptors(sp.GetRequiredService<AuditSaveChangesInterceptor>(), sp.GetRequiredService<InventoryChangeCommitInterceptor>(),
                    sp.GetRequiredService<RaceGateInterceptor>());
                options.ConfigureWarnings(w => w.Ignore(CoreEventId.PossibleIncorrectRequiredNavigationWithQueryFilterInteractionWarning));
            });
            _provider = services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true });
            await using var scope = _provider.CreateAsyncScope();
            await scope.ServiceProvider.GetRequiredService<PermissionSeeder>().SeedAsync(default);
        }
        catch
        {
            await DisposeAsync();
            throw;
        }
    }

    /// <summary>Una petición nueva: scope + TenantContext. Por omisión administrador de plataforma (todos los permisos); con perms se limita a esos permisos.</summary>
    public RealScope Scope(int tenantId, int userId, bool platformAdmin = true)
    {
        var scope = _provider!.CreateAsyncScope();
        var t = scope.ServiceProvider.GetRequiredService<TenantContext>();
        (t.TenantId, t.UserId, t.IsAuthenticated, t.IsPlatformAdmin) = (tenantId, userId, true, platformAdmin);
        return new RealScope(scope, t);
    }

    /// <summary>Un mundo nuevo: compañía con sus módulos, un usuario, almacén con una posición de picking, un cliente con consignatario y productos con existencia.</summary>
    public async Task<RealWorld> NewWorldAsync(string name, int products = 2, decimal stock = 50m, bool tax = false)
    {
        var n = Interlocked.Increment(ref _seq);
        int tenantId, userId;
        await using (var raw = new SqlConnection(ConnectionString))
        {
            await raw.OpenAsync();
            async Task<object?> Scalar(string sql) { await using var c = raw.CreateCommand(); c.CommandText = sql; return await c.ExecuteScalarAsync(); }
            tenantId = Convert.ToInt32(await Scalar($"INSERT dbo.Tenant (Name, DefaultLangCode) OUTPUT INSERTED.TenantId VALUES (N'{name} {n}', N'es')"));
            var modules = new List<string> { ModuleKeys.SalesOrders, ModuleKeys.Billing, ModuleKeys.Catalog };
            if (tax) modules.Add(ModuleKeys.Tax);
            foreach (var m in modules)
                await Scalar($"IF EXISTS (SELECT 1 FROM dbo.ModuleDefinition WHERE ModuleKey = N'{m}') INSERT dbo.TenantModule (TenantId, ModuleKey, IsEnabled) VALUES ({tenantId}, N'{m}', 1)");
            userId = Convert.ToInt32(await Scalar($"""
                INSERT dbo.AspNetUsers (UserName, NormalizedUserName, Email, NormalizedEmail, EmailConfirmed, PasswordHash, SecurityStamp, ConcurrencyStamp, PhoneNumberConfirmed,
                    TwoFactorEnabled, LockoutEnabled, AccessFailedCount, FullName, DefaultTenantId, IsActive, CreatedAtUtc, IsPlatformAdmin, OnboardingRequired, MustChangePassword, LockoutLevel)
                OUTPUT INSERTED.Id
                VALUES (N'u{tenantId}', N'U{tenantId}', N'u{tenantId}@pruebas.invalid', N'U{tenantId}@PRUEBAS.INVALID', 1, N'x', N'x', N'x', 0, 0, 0, 0, N'Usuario {n}', {tenantId}, 1, SYSUTCDATETIME(), 0, 0, 0, 0)
                """));
        }
        var w = new RealWorld(this, tenantId, userId);
        await w.SeedAsync(products, stock);
        return w;
    }

    public async Task DisposeAsync()
    {
        if (_provider is not null) await _provider.DisposeAsync();
        if (_database is null) return;
        SqlConnection.ClearAllPools();
        var master = new SqlConnectionStringBuilder(Environment.GetEnvironmentVariable(TenantIsolationSqlServerFixture.EnvVar)) { InitialCatalog = "master" }.ConnectionString;
        await using var c = new SqlConnection(master);
        await c.OpenAsync();
        await using var cmd = c.CreateCommand();
        cmd.CommandText = $"IF DB_ID('{_database}') IS NOT NULL BEGIN ALTER DATABASE [{_database}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [{_database}]; END";
        await cmd.ExecuteNonQueryAsync();
    }
}

/// <summary>Una «petición»: su scope de DI (con sus servicios scoped) y su contexto de compañía.</summary>
public sealed class RealScope(AsyncServiceScope scope, TenantContext tenant) : IAsyncDisposable
{
    public TenantContext Tenant { get; } = tenant;
    public T Get<T>() where T : notnull => scope.ServiceProvider.GetRequiredService<T>();
    public TeikemDbContext Db => Get<TeikemDbContext>();
    public RaceGate Gate => Get<RaceGate>();
    public ValueTask DisposeAsync() => scope.DisposeAsync();
}

/// <summary>Los ids del mundo sembrado en una compañía de la base real.</summary>
public sealed class RealWorld(RealOrdersFixture fx, int tenantId, int userId)
{
    public string ConnectionString { get; } = fx.ConnectionString!;
    public int TenantId { get; } = tenantId;
    public int UserId { get; } = userId;
    public Guid WarehousePublicId { get; private set; }
    public int WarehouseId { get; private set; }
    public int BinId { get; private set; }
    public Guid ClientPublicId { get; private set; }
    public int ClientId { get; private set; }
    public Guid ConsigneePublicId { get; private set; }
    public List<(int Id, Guid PublicId, string Sku)> Products { get; } = new();

    public RealScope Scope(int? userId = null, bool platformAdmin = true) => fx.Scope(TenantId, userId ?? UserId, platformAdmin);

    internal async Task SeedAsync(int products, decimal stock)
    {
        await using var s = Scope();
        var db = s.Db;
        int Lookup(string domain, string code) => db.LookupCodes.AsNoTracking().Single(l => l.Entity == domain && l.InternalCode == code).LookupCodeId;
        int Status(string domain, string code) => db.StatusCodes.AsNoTracking().Single(x => x.Entity == domain && x.InternalCode == code).StatusCodeId;

        var wh = new Warehouse
        {
            PublicId = Guid.NewGuid(), TenantId = TenantId, Code = "W1", Name = "Almacén 1", CountryLookupId = Lookup(LookupDomains.Country, "PR"),
            StatusCodeId = Status(StatusDomains.WarehouseStatus, WarehouseStatuses.Active), IsActive = true,
        };
        db.Warehouses.Add(wh);
        await db.SaveChangesAsync();
        var zone = new WarehouseZone { WarehouseId = wh.WarehouseId, Code = "PZ", Name = "Picking", ZoneTypeLookupId = Lookup(LookupDomains.ZoneType, ZoneTypes.Picking), IsActive = true };
        db.WarehouseZones.Add(zone);
        await db.SaveChangesAsync();
        var bin = new WarehouseBin { WarehouseZoneId = zone.WarehouseZoneId, WarehouseId = wh.WarehouseId, Code = "P-01", IsActive = true };
        db.WarehouseBins.Add(bin);
        var client = new Client
        {
            PublicId = Guid.NewGuid(), TenantId = TenantId, Code = "C1", Name = "Farmacia Uno", StatusCodeId = Status(StatusDomains.ClientStatus, ClientStatuses.Active),
            IsActive = true, CreatedAtUtc = DateTime.UtcNow,
        };
        db.Clients.Add(client);
        await db.SaveChangesAsync();
        var consignee = new Location
        {
            TenantId = TenantId, ClientId = client.ClientId, PublicId = Guid.NewGuid(), Name = "Farmacia Uno", Line1 = "Calle 1", City = "Ponce", IsActive = true,
            LocationTypeLookupId = Lookup(LookupDomains.LocationType, LocationTypes.Delivery), CountryLookupId = Lookup(LookupDomains.Country, "PR"), CreatedAtUtc = DateTime.UtcNow,
        };
        db.Locations.Add(consignee);
        // el contrato vigente con su tarifa para que el empaque real (que crea el envío y lo cotiza) funcione
        var contract = new Contract
        {
            PublicId = Guid.NewGuid(), TenantId = TenantId, ClientId = client.ClientId, ContractNumber = "K-" + TenantId, Title = "Marco", StartDate = new DateOnly(2026, 1, 1),
            StatusCodeId = Status(StatusDomains.ContractStatus, ContractStatuses.Active), BillPerService = true, IsActive = true,
        };
        db.Set<Contract>().Add(contract);
        await db.SaveChangesAsync();
        await s.Get<RateService>().AddComponentAsync(contract.PublicId, new RateComponentCreateRequest("PER_SERVICE", "STANDARD", "BOX", 15m, new DateOnly(2026, 1, 1)), default);
        db.ChangeTracker.Clear();
        for (var i = 1; i <= products; i++)
        {
            var p = new Product
            {
                PublicId = Guid.NewGuid(), TenantId = TenantId, Sku = "MED-" + i, Name = "Producto MED-" + i, BaseUomLookupId = Lookup(LookupDomains.UnitOfMeasure, "UN"),
                TrackingTypeLookupId = Lookup(LookupDomains.TrackingType, TrackingTypes.None), IsActive = true, PurchaseCost = 1m, SalePrice = 10m * i,
            };
            db.Products.Add(p);
            await db.SaveChangesAsync();
            db.StockBalances.Add(new StockBalance { TenantId = TenantId, ProductId = p.ProductId, WarehouseId = wh.WarehouseId, WarehouseBinId = bin.WarehouseBinId, QtyOnHand = stock, UpdatedAtUtc = DateTime.UtcNow });
            Products.Add((p.ProductId, p.PublicId, p.Sku));
        }
        await db.SaveChangesAsync();
        (WarehouseId, WarehousePublicId, BinId, ClientId, ClientPublicId, ConsigneePublicId) = (wh.WarehouseId, wh.PublicId, bin.WarehouseBinId, client.ClientId, client.PublicId, consignee.PublicId);
    }
}

[CollectionDefinition(Name)]
public sealed class RealOrdersCollection : ICollectionFixture<RealOrdersFixture>
{
    public const string Name = "Lote 249 con SQL Server real";
}

[Collection(RealOrdersCollection.Name)]
public sealed class RealOrdersSmokeTests(RealOrdersFixture fx)
{
    [SqlServerFact]
    public async Task The_real_world_seeds_and_a_sales_order_is_requested()
    {
        var w = await fx.NewWorldAsync("Humo");
        await using var s = w.Scope();
        var svc = s.Get<SalesOrderService>();
        var draft = await svc.CreateAsync(new Teikem.Infrastructure.Contracts.SalesOrderRequest(w.WarehousePublicId, w.ClientPublicId, ConsigneePublicId: w.ConsigneePublicId,
            Lines: new[] { new Teikem.Infrastructure.Contracts.SalesOrderLineRequest(w.Products[0].PublicId, 3m) }, DeliveryMode: SalesDeliveryModes.Delivery), default);
        var o = await svc.RequestAsync(draft.PublicId, null, default);
        Assert.Equal(SalesOrderStatuses.Requested, o.Status);
    }
}
