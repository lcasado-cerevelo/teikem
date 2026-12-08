using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Teikem.Domain.Billing;
using Teikem.Domain.Clients;
using Teikem.Domain.Sales;

namespace Teikem.Infrastructure.Persistence.Configurations;

// Lote 257 — cuentas por cobrar y morosidad. Mapeo 1:1 con la sección «2026-12-08 — Lote 257» de logistica-db-update.sql. Los CHECK (tipo de fila, origen, estados)
// viven también en el SQL; aquí quedan los largos, la precisión y los índices para que el modelo coincida.

public sealed class ArImportBatchConfiguration : IEntityTypeConfiguration<ArImportBatch>
{
    public void Configure(EntityTypeBuilder<ArImportBatch> b)
    {
        b.ToTable("ArImportBatch");
        b.HasKey(x => x.ArImportBatchId);
        b.Property(x => x.PublicId).HasDefaultValueSql("NEWID()").ValueGeneratedOnAdd();
        b.Property(x => x.FileName).HasMaxLength(260).IsRequired();
        b.Property(x => x.Sha256).HasColumnType("char(64)").IsRequired();
        b.Property(x => x.CutoffDate).HasColumnType("date");
        b.Property(x => x.TotalOpen).HasColumnType("decimal(18,2)");
        b.Property(x => x.TotalOverdue).HasColumnType("decimal(18,2)");
        b.Property(x => x.TotalCredits).HasColumnType("decimal(18,2)");
        b.Property(x => x.ReportTotal).HasColumnType("decimal(18,2)");
        b.HasIndex(x => x.PublicId).HasDatabaseName("UX_ArImportBatch_PublicId").IsUnique();
        b.HasIndex(x => new { x.TenantId, x.IsActive, x.ImportedAtUtc }).HasDatabaseName("IX_ArImportBatch_Tenant");
    }
}

public sealed class ArOpenItemConfiguration : IEntityTypeConfiguration<ArOpenItem>
{
    public void Configure(EntityTypeBuilder<ArOpenItem> b)
    {
        b.ToTable("ArOpenItem");
        b.HasKey(x => x.ArOpenItemId);
        b.Property(x => x.ItemType).HasMaxLength(20).IsRequired();
        b.Property(x => x.DocNumber).HasMaxLength(40);
        b.Property(x => x.DocDate).HasColumnType("date");
        b.Property(x => x.DueDate).HasColumnType("date");
        b.Property(x => x.NameRaw).HasMaxLength(200).IsRequired();
        b.Property(x => x.TermsRaw).HasMaxLength(40);
        b.Property(x => x.PoNumber).HasMaxLength(40);
        b.Property(x => x.OpenBalance).HasColumnType("decimal(18,2)");
        b.Property(x => x.Origin).HasMaxLength(20).IsRequired();
        b.Property(x => x.DueDateTeikem).HasColumnType("date");
        b.HasIndex(x => new { x.TenantId, x.ArImportBatchId }).HasDatabaseName("IX_ArOpenItem_Batch");
        b.HasIndex(x => new { x.TenantId, x.ClientId }).HasDatabaseName("IX_ArOpenItem_Client");
        b.HasIndex(x => new { x.TenantId, x.DocNumber }).HasDatabaseName("IX_ArOpenItem_DocNumber");
        b.HasOne<ArImportBatch>().WithMany().HasForeignKey(x => x.ArImportBatchId).OnDelete(DeleteBehavior.NoAction);
        b.HasOne<Client>().WithMany().HasForeignKey(x => x.ClientId).OnDelete(DeleteBehavior.NoAction);
        b.HasOne<Invoice>().WithMany().HasForeignKey(x => x.InvoiceId).OnDelete(DeleteBehavior.NoAction);
    }
}

public sealed class ArInvoiceEventConfiguration : IEntityTypeConfiguration<ArInvoiceEvent>
{
    public void Configure(EntityTypeBuilder<ArInvoiceEvent> b)
    {
        b.ToTable("ArInvoiceEvent");
        b.HasKey(x => x.ArInvoiceEventId);
        b.Property(x => x.FromState).HasMaxLength(20);
        b.Property(x => x.ToState).HasMaxLength(20).IsRequired();
        b.Property(x => x.Note).HasMaxLength(500);
        b.HasIndex(x => new { x.TenantId, x.InvoiceId, x.AtUtc }).HasDatabaseName("IX_ArInvoiceEvent_Invoice");
        b.HasOne<Invoice>().WithMany().HasForeignKey(x => x.InvoiceId).OnDelete(DeleteBehavior.NoAction);
        b.HasOne<ArImportBatch>().WithMany().HasForeignKey(x => x.ArImportBatchId).OnDelete(DeleteBehavior.NoAction);
    }
}
