using System.Data;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Common;
using Teikem.Domain.Numbering;
using Teikem.Domain.Orders;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence;

namespace Teikem.Infrastructure.Orders
{
    /// <summary>
    /// Contador atómico de numeración sobre dbo.NumberSequence (Lote 3, P1). El TenantId sale SIEMPRE del principal.
    ///
    /// Protocolo:
    /// 1. EnsureAsync corre en autocommit ANTES de la transacción del alta: crea la fila del contador si falta
    ///    (idempotente; una carrera entre dos primeros llamadores se resuelve ignorando la violación de UQ_NumberSequence).
    ///    Así dentro de la transacción solo corre el UPDATE y no hay errores de sentencia que la invaliden.
    /// 2. NextAsync corre dentro de la transacción ambiente del llamador: UPDATE … OUTPUT deleted.NextValue toma un
    ///    bloqueo de fila que dura hasta el commit/rollback, lo que serializa las altas simultáneas del mismo ámbito y
    ///    hace que un rollback devuelva el número (sin huecos). Llamado fuera de una transacción consume el valor en
    ///    autocommit: así OrderService "salta" un número automático que chocó con uno tecleado.
    /// 3. Lote 250 — NextNumberAsync (documentos de la compañía): el mismo UPDATE … OUTPUT sobre la fila (compañía o cliente, período); si la fila
    ///    del período todavía no existe (primera vez, o cambió el día/mes/año), en el MISMO lote y dentro de la misma transacción la inserta con
    ///    NextValue 2 y devuelve 1. El INSERT lleva NOT EXISTS con UPDLOCK, HOLDLOCK (la segunda alta simultánea espera a la primera y después ve
    ///    la fila) y, por si acaso, la violación del único se atrapa en el propio SQL y se vuelve al UPDATE: nunca se pierde ni se repite un número
    ///    ni queda un error de sentencia que invalide la transacción.
    /// </summary>
    public sealed class NumberSequenceService(TeikemDbContext db, ITenantContext tenant, INumberPatternProvider? patterns = null, ITenantClock? clock = null, INumberExistence? existence = null)
        : INumberSequenceService
    {
        private const string EnsureSql = """
            INSERT INTO dbo.NumberSequence (TenantId, Kind, ClientId, PeriodKey, NextValue)
            SELECT @t, @k, @c, @p, 1
            WHERE NOT EXISTS (
                SELECT 1 FROM dbo.NumberSequence
                WHERE TenantId = @t AND Kind = @k AND ((ClientId IS NULL AND @c IS NULL) OR ClientId = @c) AND PeriodKey = @p)
            """;

        // La columna de salida debe llamarse [Value]: es el nombre que SqlQueryRaw<long> de EF Core 8 materializa.
        // La consulta NO se compone (sin Where/First/Take): así EF ejecuta el UPDATE tal cual, sin envolverlo en subconsulta.
        private const string NextSql = """
            UPDATE dbo.NumberSequence SET NextValue = NextValue + 1
            OUTPUT deleted.NextValue AS [Value]
            WHERE TenantId = @t AND Kind = @k AND ((ClientId IS NULL AND @c IS NULL) OR ClientId = @c) AND PeriodKey = @p
            """;

        /// <summary>Lote 250: UPDATE y, si falta la fila del período, INSERT seguro (ver el protocolo). {0} = predicado del cliente (con o sin NULL, para que el único se use por búsqueda).</summary>
        private const string DrawSqlTemplate = """
            DECLARE @o TABLE (V BIGINT NOT NULL);
            UPDATE dbo.NumberSequence SET NextValue = NextValue + 1 OUTPUT deleted.NextValue INTO @o
            WHERE TenantId = @t AND Kind = @k AND {0} AND PeriodKey = @p;
            IF NOT EXISTS (SELECT 1 FROM @o)
            BEGIN
                BEGIN TRY
                    INSERT INTO dbo.NumberSequence (TenantId, Kind, ClientId, PeriodKey, NextValue)
                    OUTPUT inserted.NextValue - 1 INTO @o
                    SELECT @t, @k, @c, @p, 2
                    WHERE NOT EXISTS (SELECT 1 FROM dbo.NumberSequence WITH (UPDLOCK, HOLDLOCK)
                                      WHERE TenantId = @t AND Kind = @k AND {0} AND PeriodKey = @p);
                END TRY
                BEGIN CATCH
                    IF ERROR_NUMBER() NOT IN (2601, 2627) THROW;
                END CATCH
                IF NOT EXISTS (SELECT 1 FROM @o)
                    UPDATE dbo.NumberSequence SET NextValue = NextValue + 1 OUTPUT deleted.NextValue INTO @o
                    WHERE TenantId = @t AND Kind = @k AND {0} AND PeriodKey = @p;
            END
            SELECT V AS [Value] FROM @o;
            """;

        /// <summary>Lote 250 («Siguiente número», solo hacia arriba): sube NextValue a @n si no es menor; sin fila la crea con @n. Sin filas de salida = rechazado (ya va más arriba).</summary>
        private const string RaiseSqlTemplate = """
            DECLARE @o TABLE (V BIGINT NOT NULL);
            UPDATE dbo.NumberSequence SET NextValue = @n OUTPUT deleted.NextValue INTO @o
            WHERE TenantId = @t AND Kind = @k AND {0} AND PeriodKey = @p AND NextValue <= @n;
            IF NOT EXISTS (SELECT 1 FROM @o)
               AND NOT EXISTS (SELECT 1 FROM dbo.NumberSequence WITH (UPDLOCK, HOLDLOCK) WHERE TenantId = @t AND Kind = @k AND {0} AND PeriodKey = @p)
            BEGIN
                INSERT INTO dbo.NumberSequence (TenantId, Kind, ClientId, PeriodKey, NextValue) VALUES (@t, @k, @c, @p, @n);
                INSERT INTO @o (V) VALUES (0);
            END
            SELECT V AS [Value] FROM @o;
            """;

        private const string NullClient = "ClientId IS NULL";
        private const string SomeClient = "ClientId = @c";

        public const string MissingRowMessage = "Falta la fila del contador; llame a EnsureAsync antes de la transacción.";

        public Task EnsureAsync(string kind, int? clientId, CancellationToken ct) => EnsureAsync(kind, clientId, string.Empty, ct);

        public async Task EnsureAsync(string kind, int? clientId, string periodKey, CancellationToken ct)
        {
            var tenantId = RequireTenantId();
            EnsureKind(kind);
            try
            {
                await db.Database.ExecuteSqlRawAsync(EnsureSql, Parameters(tenantId, kind, clientId, periodKey), ct);
            }
            catch (Exception ex) when (IsUniqueViolation(ex))
            {
                // Otro llamador creó la fila entre el NOT EXISTS y el INSERT: ya existe, que es lo que queríamos.
            }
        }

        public Task<long> NextAsync(string kind, int? clientId, CancellationToken ct) => NextAsync(kind, clientId, string.Empty, ct);

        public async Task<long> NextAsync(string kind, int? clientId, string periodKey, CancellationToken ct)
        {
            var tenantId = RequireTenantId();
            EnsureKind(kind);
            var values = await db.Database
                .SqlQueryRaw<long>(NextSql, Parameters(tenantId, kind, clientId, periodKey))
                .ToListAsync(ct);
            if (values.Count == 0) throw new InvalidOperationException(MissingRowMessage);
            return values[0];
        }

        public async Task<string> NextNumberAsync(string kind, NumberContext context, CancellationToken ct)
        {
            ArgumentNullException.ThrowIfNull(context);
            var tenantId = RequireTenantId();
            EnsureKind(kind);
            // Lote 252: también los números POR CLIENTE de la orden de envío (envío y factura del cliente: con patrón de la compañía; paquete: solo
            // el formato propio del cliente). El plan (patrón, reinicio, ámbito) es lógica pura compartida con el contador de las pruebas.
            var doc = NumberDocumentCatalog.FindAny(kind)
                ?? throw new ArgumentOutOfRangeException(nameof(kind), kind, $"El tipo de número «{kind}» no está en el catálogo de documentos de la compañía.");
            var setting = patterns is null || !NumberDocumentCatalog.Contains(kind) ? NumberPatternProvider.Factory(doc) : await patterns.GetAsync(kind, ct);
            var c = clock ?? TenantClock.Default;
            var local = CompanyNumbering.LocalMoment(LocalDay.ToLocal(c.UtcNow, c.Zone), context.DocumentDate);
            var plan = CompanyNumbering.Plan(doc, setting.Pattern, setting.ResetPeriod, context, local);

            string? clientCode = null, consigneeCode = null;
            if (plan.UsesClientCode)
                clientCode = context.ClientCode ?? (context.ClientId is int cid
                    ? await db.Clients.AsNoTracking().Where(x => x.ClientId == cid).Select(x => x.Code).FirstOrDefaultAsync(ct)
                    : null);
            if (plan.UsesConsigneeCode)
                consigneeCode = context.ConsigneeCode ?? (context.ConsigneeLocationId is int lid
                    ? await db.Locations.AsNoTracking().Where(x => x.LocationId == lid).Select(x => x.Code).FirstOrDefaultAsync(ct)
                    : null);

            // Lote 254: si el número dibujado ya está en uso (tecleado a mano, importado, contador movido hacia atrás) se SALTA y se toma el siguiente,
            // hasta MaxSkips veces; el índice único sigue siendo la red de seguridad si dos altas simultáneas llegan al mismo número.
            for (var skipped = 0; ; skipped++)
            {
                var seq = await DrawAsync(tenantId, kind, plan.Scope.ClientId, plan.Scope.PeriodKey, ct);
                var number = NumberTemplate.Render(plan.Parsed.Tokens, seq, new NumberTemplate.Values(local, clientCode, consigneeCode));
                if (number.Length > doc.MaxLength)
                {
                    // el formato propio del cliente que desborda sin código de consignatario: el 409 de siempre («acorte el patrón en la ficha del cliente»)
                    if (plan.IsOwnPattern && string.IsNullOrWhiteSpace(consigneeCode)) throw new ConflictException(NumberingRules.GeneratedTooLongMessage(kind));
                    throw new StatusRuleException(NumberTemplate.ResolvedTooLongMessage);
                }
                if (existence is null || !await existence.ExistsAsync(tenantId, kind, number, context.ClientId, ct)) return number;
                if (skipped >= MaxSkips) throw new ConflictException(NoFreeNumberMessage(doc.NameEs, MaxSkips));
            }
        }

        /// <summary>Lote 254: cuántos números en uso se saltan seguidos antes de rendirse (un hueco más largo de lo normal: revisar «Siguiente número»).</summary>
        public const int MaxSkips = 25;

        /// <summary>Lote 254: se agotaron los intentos de encontrar un número libre (409).</summary>
        public static string NoFreeNumberMessage(string documentName, int attempts)
            => $"No se encontró un número libre para «{documentName}» después de {attempts} intentos: ya están en uso. Suba el «Siguiente número» en la configuración de numeración.";

        /// <summary>
        /// Lote 252 — vista previa del siguiente número de un documento (sin consumir el contador): el plan con el patrón indicado (o el vigente),
        /// el siguiente valor del contador de ese ámbito y el número dibujado. Para la ficha del cliente.
        /// </summary>
        public async Task<(NumberPlan Plan, long Next, string Number)> PreviewNumberAsync(string kind, NumberContext context, CancellationToken ct)
        {
            ArgumentNullException.ThrowIfNull(context);
            EnsureKind(kind);
            var doc = NumberDocumentCatalog.FindAny(kind)
                ?? throw new ArgumentOutOfRangeException(nameof(kind), kind, $"El tipo de número «{kind}» no está en el catálogo de documentos de la compañía.");
            var setting = patterns is null || !NumberDocumentCatalog.Contains(kind) ? NumberPatternProvider.Factory(doc) : await patterns.GetAsync(kind, ct);
            var c = clock ?? TenantClock.Default;
            var local = CompanyNumbering.LocalMoment(LocalDay.ToLocal(c.UtcNow, c.Zone), context.DocumentDate);
            var plan = CompanyNumbering.Plan(doc, setting.Pattern, setting.ResetPeriod, context, local);
            var next = await PeekAsync(kind, plan.Scope.ClientId, plan.Scope.PeriodKey, ct);
            var number = NumberTemplate.Render(plan.Parsed.Tokens, next,
                new NumberTemplate.Values(local, plan.UsesClientCode ? context.ClientCode : null, plan.UsesConsigneeCode ? context.ConsigneeCode : null));
            return (plan, next, number);
        }

        /// <summary>Lote 250: consume el valor del ámbito (cliente, período), creando la fila si falta (ver el protocolo, punto 3).</summary>
        public async Task<long> DrawAsync(int tenantId, string kind, int? clientId, string periodKey, CancellationToken ct)
        {
            var sql = string.Format(System.Globalization.CultureInfo.InvariantCulture, DrawSqlTemplate, clientId is null ? NullClient : SomeClient);
            var values = await db.Database.SqlQueryRaw<long>(sql, Parameters(tenantId, kind, clientId, periodKey)).ToListAsync(ct);
            if (values.Count == 0) throw new InvalidOperationException(MissingRowMessage);
            return values[0];
        }

        /// <summary>Lote 250: el siguiente valor que entregaría el contador de ese ámbito (1 si la fila aún no existe). Solo lectura.</summary>
        public async Task<long> PeekAsync(string kind, int? clientId, string periodKey, CancellationToken ct)
        {
            var tenantId = RequireTenantId();
            EnsureKind(kind);
            var next = await db.NumberSequences.AsNoTracking()
                .Where(n => n.TenantId == tenantId && n.Kind == kind && n.ClientId == clientId && n.PeriodKey == periodKey)
                .Select(n => (long?)n.NextValue).FirstOrDefaultAsync(ct);
            return next ?? 1;
        }

        /// <summary>
        /// Lote 250 («Siguiente número», solo hacia arriba): deja el contador del ámbito en <paramref name="nextValue"/> si no es menor que el
        /// actual (atómico: un alta simultánea no se pierde). false = el contador ya iba más arriba (el llamador responde 409).
        /// </summary>
        public async Task<bool> RaiseNextAsync(string kind, int? clientId, string periodKey, long nextValue, CancellationToken ct)
        {
            if (nextValue < 1) throw new ArgumentOutOfRangeException(nameof(nextValue), nextValue, "El siguiente número debe ser 1 o más.");
            var tenantId = RequireTenantId();
            EnsureKind(kind);
            var sql = string.Format(System.Globalization.CultureInfo.InvariantCulture, RaiseSqlTemplate, clientId is null ? NullClient : SomeClient);
            var p = Parameters(tenantId, kind, clientId, periodKey).Append(new SqlParameter("@n", SqlDbType.BigInt) { Value = nextValue }).ToArray();
            var values = await db.Database.SqlQueryRaw<long>(sql, p).ToListAsync(ct);
            return values.Count > 0;
        }

        private int RequireTenantId()
            => tenant is TenantContext tc ? tc.RequireTenantId() : tenant.TenantId ?? throw new ForbiddenException("No hay tenant activo en la sesión.");

        private static object[] Parameters(int tenantId, string kind, int? clientId, string periodKey) =>
        [
            new SqlParameter("@t", SqlDbType.Int) { Value = tenantId },
            new SqlParameter("@k", SqlDbType.VarChar, 20) { Value = kind },
            new SqlParameter("@c", SqlDbType.Int) { Value = clientId.HasValue ? clientId.Value : DBNull.Value },
            new SqlParameter("@p", SqlDbType.VarChar, NumberResetPeriods.PeriodKeyMaxLength) { Value = periodKey ?? string.Empty },
        ];

        private static void EnsureKind(string kind)
        {
            if (!NumberingRules.IsKnownKind(kind))
                throw new ArgumentOutOfRangeException(nameof(kind), kind, "Tipo de número desconocido; use ORDER, INVOICE, PACKAGE o PACKBATCH.");
        }

        /// <summary>Violación de UNIQUE (2627) o índice único (2601) en cualquier nivel de la cadena de excepciones.</summary>
        private static bool IsUniqueViolation(Exception ex)
        {
            for (Exception? e = ex; e is not null; e = e.InnerException)
            {
                if (e is SqlException sql)
                {
                    foreach (SqlError err in sql.Errors)
                        if (err.Number is 2601 or 2627) return true;
                    return sql.Number is 2601 or 2627;
                }
            }
            return false;
        }
    }
}
