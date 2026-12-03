using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Teikem.Api.Controllers;
using Teikem.Domain.Catalogs;
using Teikem.Domain.Clients;
using Teikem.Domain.Constants;
using Teikem.Domain.Integrations;
using Teikem.Domain.Orders;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Localization;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Mensajes bilingües F4, pieza H3 (docs/plan-mensajes-bilingues.md §6.2-9, §6.4 «¿quién va a leer esto?», §6.5 lo guardado no se migra): el resultado de una
/// importación se guarda en español y se muestra en el idioma de la petición (<see cref="ImportResultText"/>). Los textos compuestos del motivo de la bandeja
/// («encabezado | Fila N · campo: mensaje», «Archivo X: mensaje», «campo: mensaje») se traducen por partes; sin plantilla, tal cual.
/// </summary>
public sealed class ImportResultLanguageTests
{
    private static readonly MessageLocalizer Localizer = new();

    [Fact]
    public void A_composite_inbox_reason_is_translated_part_by_part()
    {
        var stored = string.Join(ImportResultText.PartSeparator,
            OrderImportService.LinesWithErrorsMessage,
            ImportResultText.RowFieldReason(3, ImportFields.PieceNumber, OrderImportService.PieceNumberTakenMessage("P-1")),
            ImportResultText.RowFieldReason(4, ImportFields.PackageType, "Tipo de paquete desconocido: CAJA."),
            "consigneeCode: No existe un consignatario con el código 'X9' para este cliente.");

        Assert.Equal("Hay líneas con errores; revise el detalle del envío. | Fila 3 · pieceNumber: El número de pieza P-1 ya existe en otro envío. | "
                     + "Fila 4 · packageType: Tipo de paquete desconocido: CAJA. | consigneeCode: No existe un consignatario con el código 'X9' para este cliente.", stored);
        Assert.Equal("There are lines with errors; review the shipment detail. | Row 3 · Piece no. (label): Piece number P-1 already exists on another shipment. | "
                     + "Row 4 · Package type: Unknown package type: CAJA. | Consignee (number): There is no consignee with code 'X9' for this client.",
            ImportResultText.Reason(Localizer, stored, "en"));
        // en español el texto es el mismo, pero la llave del campo sale con su etiqueta (como en la pantalla de importar)
        Assert.Equal("Hay líneas con errores; revise el detalle del envío. | Fila 3 · N.º de pieza (label): El número de pieza P-1 ya existe en otro envío. | "
                     + "Fila 4 · Tipo de paquete: Tipo de paquete desconocido: CAJA. | Consignatario (número): No existe un consignatario con el código 'X9' para este cliente.",
            ImportResultText.Reason(Localizer, stored, "es"));
    }

    [Fact]
    public void The_file_prefix_and_a_single_reason_are_translated_and_what_has_no_template_stays_as_is()
    {
        Assert.Equal("File pedidos.csv: The file has no data rows.", ImportResultText.Reason(Localizer, ImportResultText.FileReason("pedidos.csv", OrderImportService.NoRowsMessage), "en"));
        Assert.Equal("Archivo pedidos.csv: El archivo no tiene filas de datos.", ImportResultText.FileReason("pedidos.csv", OrderImportService.NoRowsMessage));
        Assert.Equal("The shipment could not be processed.", ImportResultText.Reason(Localizer, "El envío no se pudo procesar.", "en"));
        // sin « |» colgado al final ni tramos vacíos
        Assert.Equal("The shipment could not be processed.", ImportResultText.Reason(Localizer, "El envío no se pudo procesar. | ", "en"));
        Assert.Equal("The shipment could not be processed. | The shipment could not be processed.", ImportResultText.Reason(Localizer, "El envío no se pudo procesar. |  | El envío no se pudo procesar. |", "en"));
        Assert.Equal("Row 2 · Weight (kg): Un detalle que nadie tradujo.", ImportResultText.Reason(Localizer, "Fila 2 · weightKg: Un detalle que nadie tradujo.", "en"));
        Assert.Equal("Un motivo viejo sin plantilla.", ImportResultText.Reason(Localizer, "Un motivo viejo sin plantilla.", "en"));
        Assert.Equal("Fila 2 · weightKg: El peso debe ser un número.", ImportResultText.Reason(null, "Fila 2 · weightKg: El peso debe ser un número.", "en"));
        Assert.Null(ImportResultText.Reason(Localizer, null, "en"));
    }

    [Fact]
    public void The_runner_reason_keeps_its_spanish_format()
    {
        var row = new ImportRowDto(1, 2, new Dictionary<string, string>(), null,
            new Dictionary<string, string> { ["lines"] = OrderImportService.LinesWithErrorsMessage, [ImportFields.Line1] = "La dirección (línea 1) es obligatoria para crear el consignatario." },
            Array.Empty<string>(), false, null, null, null, null, false,
            new[] { new ImportLineDto(2, ImportLineKinds.Piece, new Dictionary<string, string>(), new Dictionary<string, string> { [ImportFields.WeightKg] = "El peso debe ser un número." }) });

        var reason = IntegrationRunner.ReasonOf(row);

        Assert.Equal("Hay líneas con errores; revise el detalle del envío. | line1: La dirección (línea 1) es obligatoria para crear el consignatario. | Fila 2 · weightKg: El peso debe ser un número.", reason);
        Assert.Equal("There are lines with errors; review the shipment detail. | Address: The address (line 1) is required to create the consignee. | Row 2 · Weight (kg): The weight must be a number.",
            ImportResultText.Reason(Localizer, reason, "en"));
    }

    [Fact]
    public void Row_errors_warnings_and_the_create_error_are_shown_in_the_request_language()
    {
        var row = new ImportRowDto(1, 2, new Dictionary<string, string> { [ImportFields.Pieces] = "x" }, null,
            new Dictionary<string, string> { [ImportFields.Pieces] = "La cantidad de piezas debe ser un número entero.", [ImportFields.PickupLine1] = OrderImportService.PickupFieldRequiredMessage("la dirección (línea 1)") },
            new[] { OrderImportService.MoreThanOneInvoiceWarning("F-1") }, false, null, null, null, "Un error del proveedor sin plantilla.", false);

        var en = Localizer.ShowImport(row, "en");

        Assert.Equal("The number of pieces must be a whole number.", en.Errors[ImportFields.Pieces]);
        Assert.Equal("To create the pickup point, the address (line 1) is missing.", en.Errors[ImportFields.PickupLine1]);   // la frase completa: nada en español
        Assert.Equal("The shipment has more than one invoice; the first one is used (F-1).", Assert.Single(en.Warnings));
        Assert.Equal("Un error del proveedor sin plantilla.", en.Error);
        Assert.Equal("x", en.Values[ImportFields.Pieces]);   // los valores del archivo no se tocan
        Assert.Same(row, Localizer.ShowImport(row, null));
        Assert.Equal(row.Errors, Localizer.ShowImport(row, "es").Errors);
    }

    [Fact]
    public void Only_the_default_variant_name_is_translated()
    {
        Assert.Equal("Variant 2", ImportResultText.VariantName(Localizer, "Variante 2", "en"));
        Assert.Equal("Variante principal", ImportResultText.VariantName(Localizer, "Variante principal", "en"));   // el nombre que escribió el usuario
        Assert.Equal("Variante 2", ImportResultText.VariantName(Localizer, "Variante 2", "es"));
    }

    [Fact]
    public void A_consignee_row_with_postal_warnings_comes_in_english()
    {
        var row = new ConsigneeImportRowDto(1, 2, new Dictionary<string, string>(), null,
            new Dictionary<string, string> { [ConsigneeImportFields.PostalCode] = PostalInference.ZipNotFoundMessage("00000") },
            new[] { PostalInference.CityFromZipWarning("00901", "San Juan"), PostalInference.ZipAdjustedWarning("00902", ZipClasses.PoBox, "00901", "San Juan") },
            false, null, null, false, VariantName: "Variante 1");

        var en = Localizer.ShowImport(row, "en");

        Assert.Equal("The ZIP code 00000 is not in the ZIP code list; correct it, or leave it empty and enter the town.", en.Errors[ConsigneeImportFields.PostalCode]);
        Assert.Equal(new[] { "Town taken from ZIP code 00901: San Juan.", "ZIP code adjusted: 00902 is a P.O. Box ZIP code; 00901 was used, a delivery ZIP code in San Juan." }, en.Warnings);
        Assert.Equal("Variant 1", en.VariantName);
    }
}

/// <summary>
/// F4 (H3) contra SQL Server REAL (base desechable de <see cref="NotificationSqlFixture"/>; se omite sin TEIKEM_TEST_SQLSERVER): un archivo con errores pasa por el
/// importador de órdenes real; el lote se GUARDA en español aunque la petición venga en inglés, y el detalle (validar y consultar el lote) sale en el idioma de
/// la petición. El motivo que el lector de integraciones arma con ese resultado (IntegrationRunner.ReasonOf) se guarda en la bandeja en español y la
/// bandeja (lista y CSV) lo muestra completo en inglés, por partes.
/// </summary>
public sealed class ImportResultLanguageSqlTests(NotificationSqlFixture fx) : IClassFixture<NotificationSqlFixture>
{
    private static readonly SemaphoreSlim CatalogGate = new(1, 1);

    private static readonly string[] Fields =
    {
        ImportFields.OrderNumber, ImportFields.ConsigneeName, ImportFields.Line1, ImportFields.City, ImportFields.PackageType, ImportFields.WeightKg, ImportFields.RequestedDate,
    };

    // E-1: dos líneas (peso ilegible y tipo de paquete desconocido); E-2: sin dirección y con una fecha inválida
    private const string Csv = "E-1,Farmacia Uno,Calle 1,Ponce,BOX,abc,\nE-1,,,,CAJA,2,\nE-2,Farmacia Dos,,Ponce,BOX,1,2026-31-31\n";

    private sealed record World(int TenantId, Guid ClientPublicId, Guid TemplatePublicId, TripTestLookups Lookups);

    private static TenantContext Ctx(int tenantId, string lang) => new() { TenantId = tenantId, UserId = 1, IsAuthenticated = true, IsPlatformAdmin = true, Lang = lang, LangFromRequest = true };

    /// <summary>Catálogos globales (una vez por base): etapas, tipo de entidad del lote, tipos de servicio, paquete y ubicación, y los estatus del lote y del cliente suspendido.</summary>
    private async Task<List<LookupCode>> CatalogAsync()
    {
        await CatalogGate.WaitAsync();
        try
        {
            await using var db = fx.NewDb(new TenantContext());
            async Task<LookupCode> L(string entity, string code)
            {
                var found = await db.LookupCodes.IgnoreQueryFilters().FirstOrDefaultAsync(l => l.Entity == entity && l.InternalCode == code && l.TenantId == null);
                if (found is not null) return found;
                var l = new LookupCode { Entity = entity, InternalCode = code, LabelJson = $"{{\"es\":\"{code}\"}}", IsActive = true };
                db.LookupCodes.Add(l);
                await db.SaveChangesAsync();
                return l;
            }
            var pipe = await L(LookupDomains.StageKind, StageKinds.Pipeline);
            var term = await L(LookupDomains.StageKind, StageKinds.Terminal);
            await L(LookupDomains.EntityType, ImportEntityTypes.ImportBatch);
            await L(LookupDomains.ServiceType, "STANDARD");
            await L(LookupDomains.PackageType, "BOX");
            await L(LookupDomains.LocationType, LocationTypes.Delivery);
            await L(LookupDomains.LocationType, LocationTypes.Both);
            async Task S(string domain, string code, int kind, int sort, bool initial = false)
            {
                if (await db.StatusCodes.IgnoreQueryFilters().AnyAsync(s => s.Entity == domain && s.InternalCode == code)) return;
                db.StatusCodes.Add(new StatusCode { Entity = domain, InternalCode = code, LabelJson = $"{{\"es\":\"{code}\"}}", StageKindLookupId = kind, SortOrder = sort, IsInitial = initial, IsActive = true });
                await db.SaveChangesAsync();
            }
            await S(ImportBatchStatuses.Domain, ImportBatchStatuses.Validated, pipe.LookupCodeId, 1, initial: true);
            await S(ImportBatchStatuses.Domain, ImportBatchStatuses.Confirmed, pipe.LookupCodeId, 2);
            await S(ImportBatchStatuses.Domain, ImportBatchStatuses.Discarded, term.LookupCodeId, 3);
            await S(StatusDomains.ClientStatus, ClientStatuses.Suspended, pipe.LookupCodeId, 9);
            return await db.LookupCodes.IgnoreQueryFilters().AsNoTracking().Where(l => l.TenantId == null).ToListAsync();
        }
        finally { CatalogGate.Release(); }
    }

    private async Task<World> WorldAsync(string name)
    {
        var lookups = new TripTestLookups();
        lookups.Load(await CatalogAsync());
        var tenantId = await fx.NewTenantAsync(name);
        await using var db = fx.NewDb(Ctx(tenantId, "es"));
        var client = new Client
        {
            PublicId = Guid.NewGuid(), TenantId = tenantId, Code = "C" + Guid.NewGuid().ToString("N")[..8], Name = "Cliente " + name, StatusCodeId = 1, IsActive = true,
            ClientAssignsOrderNumber = true, CreatedAtUtc = DateTime.UtcNow,
        };
        db.Clients.Add(client);
        await db.SaveChangesAsync();
        var template = await new ImportTemplateService(db, Ctx(tenantId, "es")).CreateAsync(new ImportTemplateCreateRequest(
            "Varias líneas", Fields.Select((f, i) => new ImportTemplateColumnDto(i + 1, f)).ToList(),
            Defaults: new Dictionary<string, string> { [ImportFields.ServiceType] = "STANDARD" }, Delimiter: ",", HasHeader: false, Kind: ImportKinds.Order,
            MultiLine: true, LineRules: new List<ImportLineRuleDto>()), ImportKinds.Order, default);
        return new World(tenantId, client.PublicId, template.PublicId, lookups);
    }

    private static (OrderImportService Service, OrderImportController Controller) Import(TeikemDbContext db, TenantContext ctx, TripTestLookups lookups)
    {
        var permissions = new PermissionService(db, ctx, new MemoryCache(new MemoryCacheOptions()), lookups, new ReceivingNullSecurityEventWriter());
        var statuses = new StatusService(db, ctx, lookups, Array.Empty<IStatusTransitionEffect>(), permissions);
        // validar y consultar no crean órdenes: OrderService, OrderStatusService, la numeración y los contactos no se usan
        var service = new OrderImportService(db, ctx, lookups, statuses, permissions, new ImportTemplateService(db, ctx), null!, null!, null!, null!);
        return (service, new OrderImportController(service, new MessageLocalizer(), ctx));
    }

    [SqlServerFact]
    public async Task A_file_with_errors_is_stored_in_spanish_and_its_detail_comes_in_the_language_of_the_request()
    {
        var w = await WorldAsync("Importación H3 detalle");
        Guid batchId;
        await using (var db = fx.NewDb(Ctx(w.TenantId, "en")))
        {
            var (_, controller) = Import(db, Ctx(w.TenantId, "en"), w.Lookups);
            var preview = await controller.ValidateJson(new ImportValidateRequest(w.TemplatePublicId, w.ClientPublicId, Csv, "pedidos.csv"), default);
            batchId = preview.BatchPublicId;
            Assert.Equal(0, preview.ValidRows);
            AssertEnglish(preview);
        }

        await using (var db = fx.NewDb(Ctx(w.TenantId, "es")))
        {
            // lo guardado sigue en español (la petición venía en inglés)
            var rowsJson = await db.ImportBatches.AsNoTracking().Where(b => b.PublicId == batchId).Select(b => b.RowsJson).SingleAsync();
            var stored = System.Text.Json.JsonSerializer.Deserialize<List<ImportRowRecord>>(rowsJson, new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web))!;
            Assert.Equal("El peso debe ser un número.", stored.Single(r => r.Values[ImportFields.OrderNumber] == "E-1").Lines![0].Errors[ImportFields.WeightKg]);
            Assert.Equal("La fecha solicitada no es válida; use yyyy-MM-dd.", stored.Single(r => r.Values[ImportFields.OrderNumber] == "E-2").Errors[ImportFields.RequestedDate]);
            Assert.DoesNotContain("must be", rowsJson);

            var (_, controller) = Import(db, Ctx(w.TenantId, "es"), w.Lookups);
            var es = await controller.Get(batchId, default);
            var e1 = es.Rows.Single(r => r.Values[ImportFields.OrderNumber] == "E-1");
            Assert.Equal(OrderImportService.LinesWithErrorsMessage, e1.Errors["lines"]);
            Assert.Equal("El peso debe ser un número.", e1.Lines![0].Errors[ImportFields.WeightKg]);
            Assert.Equal("Tipo de paquete desconocido: CAJA.", e1.Lines[1].Errors[ImportFields.PackageType]);
        }

        await using (var db = fx.NewDb(Ctx(w.TenantId, "en")))
        {
            var (_, controller) = Import(db, Ctx(w.TenantId, "en"), w.Lookups);
            AssertEnglish(await controller.Get(batchId, default));   // el lote ya guardado, consultado en inglés
        }
    }

    private static void AssertEnglish(ImportPreviewDto preview)
    {
        var e1 = preview.Rows.Single(r => r.Values[ImportFields.OrderNumber] == "E-1");
        Assert.Equal("There are lines with errors; review the shipment detail.", e1.Errors["lines"]);
        Assert.Equal("The weight must be a number.", e1.Lines![0].Errors[ImportFields.WeightKg]);
        Assert.Equal("Unknown package type: CAJA.", e1.Lines[1].Errors[ImportFields.PackageType]);
        var e2 = preview.Rows.Single(r => r.Values[ImportFields.OrderNumber] == "E-2");
        Assert.Equal("The address (line 1) is required to create the consignee.", e2.Errors[ImportFields.Line1]);
        Assert.Equal("The requested date is not valid; use yyyy-MM-dd.", e2.Errors[ImportFields.RequestedDate]);
    }

    [SqlServerFact]
    public async Task The_integration_inbox_shows_the_whole_composite_reason_in_english_and_keeps_it_in_spanish_in_the_database()
    {
        var w = await WorldAsync("Importación H3 bandeja");
        string reason;
        await using (var db = fx.NewDb(Ctx(w.TenantId, "es")))
        {
            // el lector de integraciones usa el servicio (sin traducir) y arma el motivo con ReasonOf
            var (service, _) = Import(db, Ctx(w.TenantId, "es"), w.Lookups);
            var preview = await service.ValidateAsync(new ImportValidateRequest(w.TemplatePublicId, w.ClientPublicId, Csv, "pedidos.csv"), OrderScope.Any, default);
            reason = IntegrationRunner.ReasonOf(preview.Rows.Single(r => r.Values[ImportFields.OrderNumber] == "E-1"));
            Assert.Equal("Hay líneas con errores; revise el detalle del envío. | Fila 1 · weightKg: El peso debe ser un número. | Fila 2 · packageType: Tipo de paquete desconocido: CAJA.", reason);

            var integration = new Integration { TenantId = w.TenantId, PublicId = Guid.NewGuid(), Name = "Pedidos ACME" };
            db.Integrations.Add(integration);
            await db.SaveChangesAsync();
            db.IntegrationInboxItems.AddRange(
                new IntegrationInboxItem { TenantId = w.TenantId, IntegrationId = integration.IntegrationId, IntegrationRunId = 1, SourceRow = 1, ReferenceKey = "E-1", Reason = reason },
                new IntegrationInboxItem { TenantId = w.TenantId, IntegrationId = integration.IntegrationId, IntegrationRunId = 1, ReferenceKey = null, Reason = ImportResultText.FileReason("pedidos.csv", OrderImportService.NoRowsMessage) });
            await db.SaveChangesAsync();
        }

        await using (var db = fx.NewDb(Ctx(w.TenantId, "en")))
        {
            var ctx = Ctx(w.TenantId, "en");
            var inbox = new IntegrationInboxService(db, ctx, null!, new MessageLocalizer());
            var page = await inbox.ListAsync(null, null, 0, 50, default);
            Assert.Equal("There are lines with errors; review the shipment detail. | Row 1 · Weight (kg): The weight must be a number. | Row 2 · Package type: Unknown package type: CAJA.",
                page.Items.Single(i => i.ReferenceKey == "E-1").Reason);
            Assert.Equal("File pedidos.csv: The file has no data rows.", page.Items.Single(i => i.ReferenceKey is null).Reason);

            var csv = await inbox.ExportPendingAsync(null, default);
            Assert.Contains("\"There are lines with errors; review the shipment detail. | Row 1 · Weight (kg): The weight must be a number. | Row 2 · Package type: Unknown package type: CAJA.\"", csv.Content);
            Assert.DoesNotContain("Fila ", csv.Content);

            // la base no cambia
            Assert.Equal(reason, await db.IntegrationInboxItems.AsNoTracking().Where(i => i.ReferenceKey == "E-1").Select(i => i.Reason).SingleAsync());
        }

        await using (var db = fx.NewDb(Ctx(w.TenantId, "es")))
        {
            var page = await new IntegrationInboxService(db, Ctx(w.TenantId, "es"), null!, new MessageLocalizer()).ListAsync(null, null, 0, 50, default);
            // en español el texto es el guardado, pero la llave del campo sale con su etiqueta
            Assert.Equal("Hay líneas con errores; revise el detalle del envío. | Fila 1 · Peso (kg): El peso debe ser un número. | Fila 2 · Tipo de paquete: Tipo de paquete desconocido: CAJA.",
                page.Items.Single(i => i.ReferenceKey == "E-1").Reason);
        }
    }
}
