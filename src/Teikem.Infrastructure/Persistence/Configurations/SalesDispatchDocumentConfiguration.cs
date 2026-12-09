using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Teikem.Domain.Sales;

namespace Teikem.Infrastructure.Persistence.Configurations;

// Lote 264 — documento de despacho de la orden de venta. Mapeo 1:1 con la sección «Lote 264» de Diseño/logistica-db-update.sql
// (en la base, además: FK a Tenant, SalesOrder y AspNetUsers; DF de PublicId, IssuedAtUtc y PrintCount; CHECK PrintCount >= 0).

public sealed class SalesDispatchDocumentConfiguration : IEntityTypeConfiguration<SalesDispatchDocument>
{
    public void Configure(EntityTypeBuilder<SalesDispatchDocument> b)
    {
        b.ToTable("SalesDispatchDocument");
        b.HasKey(d => d.SalesDispatchDocumentId);
        b.Property(d => d.PublicId).HasDefaultValueSql("NEWID()").ValueGeneratedOnAdd();
        b.Property(d => d.Number).HasMaxLength(40).IsRequired();
        b.Property(d => d.RowVersion).IsRowVersion();
        b.HasOne<SalesOrder>().WithMany().HasForeignKey(d => d.SalesOrderId).OnDelete(DeleteBehavior.NoAction);
        b.HasIndex(d => d.PublicId).IsUnique().HasDatabaseName("UQ_SalesDispatchDocument_PublicId");
        b.HasIndex(d => new { d.TenantId, d.SalesOrderId }).IsUnique().HasDatabaseName("UQ_SalesDispatchDocument_Order");
        b.HasIndex(d => new { d.TenantId, d.Number }).IsUnique().HasDatabaseName("UQ_SalesDispatchDocument_Number");
    }
}
