using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Teikem.Domain.Sales;

namespace Teikem.Infrastructure.Persistence.Configurations;

// Lote 57 (P4, S1) — órdenes de venta. Mapeo 1:1 con la sección «2026-10-15 (k)» de Diseño/logistica-db-update.sql.

public sealed class SalesOrderConfiguration : IEntityTypeConfiguration<SalesOrder>
{
    public void Configure(EntityTypeBuilder<SalesOrder> b)
    {
        b.ToTable("SalesOrder");
        b.HasKey(o => o.SalesOrderId);
        b.Property(o => o.PublicId).HasDefaultValueSql("NEWID()").ValueGeneratedOnAdd();
        b.Property(o => o.Number).HasMaxLength(40).IsRequired();
        b.Property(o => o.RequestedDate).HasColumnType("date");
        b.Property(o => o.RequiredDate).HasColumnType("date");
        b.Property(o => o.Notes).HasMaxLength(500);
        b.Property(o => o.Subtotal).HasColumnType("decimal(18,4)");
        b.Property(o => o.TaxAmount).HasColumnType("decimal(18,4)");
        // Lote 222 (sección 2026-11-07 de update.sql): urgente, entrega, forma de pago, envío, consignación, autorización y prospecto
        b.Property(o => o.DeliveryMode).HasColumnType("varchar(10)");
        b.Property(o => o.ShippingCharge).HasColumnType("decimal(18,2)");
        b.Property(o => o.ShippingTaxAmount).HasColumnType("decimal(18,4)");
        b.Property(o => o.AuthorizedByName).HasMaxLength(150);
        b.Property(o => o.SubmittedWithAuth).HasColumnType("varchar(10)");
        b.Property(o => o.PaymentChangeNote).HasMaxLength(300);   // Lote 260 (sección 2026-12-09 de update.sql)
        b.HasOne<Teikem.Domain.Catalogs.LookupCode>().WithMany().HasForeignKey(o => o.PaymentMethodLookupId).OnDelete(DeleteBehavior.NoAction);
        b.HasOne<Teikem.Domain.Catalogs.LookupCode>().WithMany().HasForeignKey(o => o.PaymentTermLookupId).OnDelete(DeleteBehavior.NoAction);
        b.HasOne<Teikem.Domain.Catalogs.LookupCode>().WithMany().HasForeignKey(o => o.ShippingReasonLookupId).OnDelete(DeleteBehavior.NoAction);
        b.HasOne<Teikem.Domain.Files.StoredFile>().WithMany().HasForeignKey(o => o.SignatureFileId).OnDelete(DeleteBehavior.NoAction);
        // Lote 249: la orden de la que esta es la adición (en la base la FK es compuesta FK_SalesOrder_Parent (ParentSalesOrderId, TenantId); aquí la simple)
        b.HasOne<SalesOrder>().WithMany().HasForeignKey(o => o.ParentSalesOrderId).OnDelete(DeleteBehavior.NoAction);
        b.HasIndex(o => new { o.TenantId, o.ParentSalesOrderId }).HasFilter("[ParentSalesOrderId] IS NOT NULL").HasDatabaseName("IX_SalesOrder_Parent");
        // Lote 263 (sección «Lote 263» de update.sql): zona y día de despacho; el índice del tablero (en la base con INCLUDE (DispatchZoneId, IsUrgent, RequestedAtUtc))
        b.Property(o => o.DispatchDate).HasColumnType("date");
        b.HasOne<Teikem.Domain.Fleet.DispatchZone>().WithMany().HasForeignKey(o => o.DispatchZoneId).OnDelete(DeleteBehavior.NoAction);
        b.HasIndex(o => new { o.TenantId, o.StatusCodeId, o.DispatchDate }).HasDatabaseName("IX_SalesOrder_DispatchBoard");
        // Lote 266 (sección «Lote 266» de update.sql): clave y revisión del pedido tomado sin conexión; índice único filtrado por compañía
        b.Property(o => o.CapturedOfflineAtUtc).HasColumnType("datetime2");
        b.HasIndex(o => new { o.TenantId, o.ClientOrderKey }).IsUnique().HasFilter("[ClientOrderKey] IS NOT NULL").HasDatabaseName("UX_SalesOrder_ClientOrderKey");
        // 2026-12-15 (sección «Medio del pedido» de update.sql): por qué medio se recibió el pedido (catálogo SalesOrderMedium)
        b.HasOne<Teikem.Domain.Catalogs.LookupCode>().WithMany().HasForeignKey(o => o.OrderMediumLookupId).OnDelete(DeleteBehavior.NoAction);
        // 2026-12-15 (sección «Pedidos parciales» de update.sql): copia de lo por confirmar de las líneas
        b.Property(o => o.PendingConfirmQty).HasColumnType("decimal(14,3)");
        b.Property(o => o.RowVersion).IsRowVersion();
        b.HasMany(o => o.Lines).WithOne().HasForeignKey(l => l.SalesOrderId);
        b.HasIndex(o => o.PublicId).IsUnique().HasDatabaseName("UQ_SalesOrder_PublicId");
        b.HasIndex(o => new { o.TenantId, o.Number }).IsUnique().HasDatabaseName("UQ_SalesOrder_Number");
        b.HasIndex(o => new { o.TenantId, o.ClientId }).HasDatabaseName("IX_SalesOrder_Client");
        b.HasIndex(o => new { o.TenantId, o.StatusCodeId }).HasDatabaseName("IX_SalesOrder_Status");
    }
}

public sealed class SalesOrderLineConfiguration : IEntityTypeConfiguration<SalesOrderLine>
{
    public void Configure(EntityTypeBuilder<SalesOrderLine> b)
    {
        b.ToTable("SalesOrderLine");
        b.HasKey(l => l.SalesOrderLineId);
        foreach (var p in new[] { nameof(SalesOrderLine.QtyOrdered), nameof(SalesOrderLine.QtyReserved), nameof(SalesOrderLine.QtyBackordered), nameof(SalesOrderLine.QtyShipped),
                     nameof(SalesOrderLine.QtyInvoiced), nameof(SalesOrderLine.QtyReturned), nameof(SalesOrderLine.QtyCredited),
                     nameof(SalesOrderLine.QtyPendingConfirm) })   // 2026-12-15 (pedidos parciales)
            b.Property(p).HasColumnType("decimal(14,3)");
        b.Property(l => l.UnitPrice).HasColumnType("decimal(18,4)");
        // 2026-12-30: precio por paquete de la oferta, su copia y el descuento del renglón (CK_SalesOrderLine_Pack y CK_SalesOrderLine_Discount en el SQL)
        b.Property(l => l.DiscountAmount).HasColumnType("decimal(18,2)");
        b.Property(l => l.PackQty).HasColumnType("decimal(18,3)");
        b.Property(l => l.PackPrice).HasColumnType("decimal(18,4)");
        b.Property(l => l.TaxRatePct).HasColumnType("decimal(9,4)");
        b.Property(l => l.TaxAmount).HasColumnType("decimal(18,4)");
        // Lote 247: copia del origen del precio (FK compuestas por compañía en la base: FK_SalesOrderLine_PriceList, _Offer y _PriceChain; aquí las simples)
        b.Property(l => l.PriceSource).HasMaxLength(20);
        b.Property(l => l.ResolvedUnitPrice).HasColumnType("decimal(18,4)");
        b.HasOne<PriceList>().WithMany().HasForeignKey(l => l.PriceListId).OnDelete(DeleteBehavior.NoAction);
        b.HasOne<Offer>().WithMany().HasForeignKey(l => l.OfferId).OnDelete(DeleteBehavior.NoAction);
        b.HasOne<Teikem.Domain.Clients.ClientChain>().WithMany().HasForeignKey(l => l.PriceChainId).OnDelete(DeleteBehavior.NoAction);
        // Lote 249: IVU manual de la línea (CK_SalesOrderLine_TaxOverride en la base)
        b.Property(l => l.TaxReason).HasMaxLength(30);
        b.Property(l => l.TaxOverrideNote).HasMaxLength(250);
        b.Property(l => l.TaxComputedRatePct).HasColumnType("decimal(9,4)");
        b.Property(l => l.TaxComputedAmount).HasColumnType("decimal(18,4)");
        b.HasIndex(l => new { l.SalesOrderId, l.LineNo }).IsUnique().HasDatabaseName("UX_SalesOrderLine_No");
        b.HasIndex(l => new { l.TenantId, l.ProductId }).HasDatabaseName("IX_SalesOrderLine_Product");
        b.HasMany(l => l.Components).WithOne().HasForeignKey(c => c.SalesOrderLineId).OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>Lote 69 — foto de los componentes de un kit en la línea (sección 2026-10-16 (q) de update.sql).</summary>
public sealed class SalesOrderLineComponentConfiguration : IEntityTypeConfiguration<SalesOrderLineComponent>
{
    public void Configure(EntityTypeBuilder<SalesOrderLineComponent> b)
    {
        b.ToTable("SalesOrderLineComponent");
        b.HasKey(c => c.SalesOrderLineComponentId);
        b.Property(c => c.Quantity).HasColumnType("decimal(16,3)");
        b.HasIndex(c => new { c.SalesOrderLineId, c.ComponentProductId }).IsUnique().HasDatabaseName("UQ_SalesOrderLineComponent");
        b.HasOne<Teikem.Domain.Wms.Product>().WithMany().HasForeignKey(c => c.ComponentProductId).OnDelete(DeleteBehavior.NoAction);
        b.HasOne<Teikem.Domain.Wms.Product>().WithMany().HasForeignKey(c => c.SubstitutedProductId).OnDelete(DeleteBehavior.NoAction);   // Lote 230
    }
}

public sealed class SalesOrderReservationConfiguration : IEntityTypeConfiguration<SalesOrderReservation>
{
    public void Configure(EntityTypeBuilder<SalesOrderReservation> b)
    {
        b.ToTable("SalesOrderReservation");
        b.HasKey(r => r.SalesOrderReservationId);
        b.Property(r => r.Quantity).HasColumnType("decimal(14,3)");
        b.HasIndex(r => r.SalesOrderLineId).HasDatabaseName("IX_SalesOrderReservation_Line");
        b.HasOne<Teikem.Domain.Wms.Product>().WithMany().HasForeignKey(r => r.ProductId).OnDelete(DeleteBehavior.NoAction);   // Lote 69
    }
}
