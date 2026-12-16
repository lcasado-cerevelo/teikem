using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Teikem.Domain.Sales;

namespace Teikem.Infrastructure.Persistence.Configurations;

// 2026-12-15 (requerimiento 1) — informe diario de visitas. Mapeo 1:1 con la sección «2026-12-15 — Informe diario de visitas» de logistica-db-update.sql. Los
// CHECK (cantidades, monto cobrado, marca o «otra») y los índices únicos filtrados viven también en el SQL; aquí quedan documentados para que el modelo coincida.

public sealed class SalesDailyVisitReportConfiguration : IEntityTypeConfiguration<SalesDailyVisitReport>
{
    public void Configure(EntityTypeBuilder<SalesDailyVisitReport> b)
    {
        b.ToTable("SalesDailyVisitReport");
        b.HasKey(x => x.SalesDailyVisitReportId);
        b.Property(x => x.PublicId).HasDefaultValueSql("NEWID()").ValueGeneratedOnAdd();
        b.Property(x => x.RouteNote).HasMaxLength(SalesVisitReportRules.RouteNoteMax);
        b.Property(x => x.Conclusion).HasMaxLength(SalesVisitReportRules.ConclusionMax);
        b.Property(x => x.ReopenReason).HasMaxLength(SalesVisitReportRules.ReopenReasonMax);
        b.Property(x => x.RowVersion).IsRowVersion();
        b.HasIndex(x => x.PublicId).HasDatabaseName("UX_SalesDailyVisitReport_PublicId").IsUnique();
        b.HasIndex(x => new { x.TenantId, x.UserId, x.ReportDate }).HasDatabaseName("UX_SalesDailyVisitReport_Day").IsUnique();
        b.HasIndex(x => new { x.TenantId, x.ReportDate }).HasDatabaseName("IX_SalesDailyVisitReport_Date");
    }
}

public sealed class SalesVisitReportConfiguration : IEntityTypeConfiguration<SalesVisitReport>
{
    public void Configure(EntityTypeBuilder<SalesVisitReport> b)
    {
        b.ToTable("SalesVisitReport");
        b.HasKey(x => x.SalesVisitReportId);
        b.Property(x => x.PublicId).HasDefaultValueSql("NEWID()").ValueGeneratedOnAdd();
        b.Property(x => x.ContactName).HasMaxLength(SalesVisitReportRules.ContactNameMax);
        b.Property(x => x.Note).HasMaxLength(SalesVisitReportRules.NoteMax);
        b.Property(x => x.CollectionAmount).HasPrecision(18, 2);
        b.HasIndex(x => x.PublicId).HasDatabaseName("UX_SalesVisitReport_PublicId").IsUnique();
        b.HasIndex(x => x.SalesFieldVisitId).HasDatabaseName("UX_SalesVisitReport_Visit").IsUnique().HasFilter("[IsActive] = 1");
        b.HasOne<SalesFieldVisit>().WithMany().HasForeignKey(x => x.SalesFieldVisitId).OnDelete(DeleteBehavior.NoAction);
    }
}

public sealed class SalesVisitReportActionConfiguration : IEntityTypeConfiguration<SalesVisitReportAction>
{
    public void Configure(EntityTypeBuilder<SalesVisitReportAction> b)
    {
        b.ToTable("SalesVisitReportAction");
        b.HasKey(x => x.SalesVisitReportActionId);
        b.HasIndex(x => new { x.SalesVisitReportId, x.ActionLookupId }).HasDatabaseName("UX_SalesVisitReportAction").IsUnique();
        b.HasOne<SalesVisitReport>().WithMany().HasForeignKey(x => x.SalesVisitReportId).OnDelete(DeleteBehavior.NoAction);
    }
}

public sealed class SalesVisitReportInventoryConfiguration : IEntityTypeConfiguration<SalesVisitReportInventory>
{
    public void Configure(EntityTypeBuilder<SalesVisitReportInventory> b)
    {
        b.ToTable("SalesVisitReportInventory");
        b.HasKey(x => x.SalesVisitReportInventoryId);
        b.HasIndex(x => new { x.SalesVisitReportId, x.VisitInventoryCategoryId }).HasDatabaseName("UX_SalesVisitReportInventory").IsUnique();
        b.HasOne<SalesVisitReport>().WithMany().HasForeignKey(x => x.SalesVisitReportId).OnDelete(DeleteBehavior.NoAction);
        b.HasOne<VisitInventoryCategory>().WithMany().HasForeignKey(x => x.VisitInventoryCategoryId).OnDelete(DeleteBehavior.NoAction);
    }
}

public sealed class SalesVisitReportCompetitorConfiguration : IEntityTypeConfiguration<SalesVisitReportCompetitor>
{
    public void Configure(EntityTypeBuilder<SalesVisitReportCompetitor> b)
    {
        b.ToTable("SalesVisitReportCompetitor");
        b.HasKey(x => x.SalesVisitReportCompetitorId);
        b.Property(x => x.OtherName).HasMaxLength(SalesVisitReportRules.OtherBrandMax);
        b.HasIndex(x => x.SalesVisitReportId).HasDatabaseName("IX_SalesVisitReportCompetitor_Report");
        b.HasOne<SalesVisitReport>().WithMany().HasForeignKey(x => x.SalesVisitReportId).OnDelete(DeleteBehavior.NoAction);
        b.HasOne<CompetitorBrand>().WithMany().HasForeignKey(x => x.CompetitorBrandId).OnDelete(DeleteBehavior.NoAction);
    }
}

public sealed class VisitInventoryCategoryConfiguration : IEntityTypeConfiguration<VisitInventoryCategory>
{
    public void Configure(EntityTypeBuilder<VisitInventoryCategory> b)
    {
        b.ToTable("VisitInventoryCategory");
        b.HasKey(x => x.VisitInventoryCategoryId);
        b.Property(x => x.PublicId).HasDefaultValueSql("NEWID()").ValueGeneratedOnAdd();
        b.Property(x => x.Code).HasMaxLength(SalesVisitReportRules.CategoryCodeMax).IsRequired();
        b.Property(x => x.LabelJson).HasMaxLength(400).IsRequired();
        b.HasIndex(x => x.PublicId).HasDatabaseName("UX_VisitInventoryCategory_PublicId").IsUnique();
        b.HasIndex(x => new { x.TenantId, x.Code }).HasDatabaseName("UX_VisitInventoryCategory_Code").IsUnique();
    }
}

public sealed class CompetitorBrandConfiguration : IEntityTypeConfiguration<CompetitorBrand>
{
    public void Configure(EntityTypeBuilder<CompetitorBrand> b)
    {
        b.ToTable("CompetitorBrand");
        b.HasKey(x => x.CompetitorBrandId);
        b.Property(x => x.PublicId).HasDefaultValueSql("NEWID()").ValueGeneratedOnAdd();
        b.Property(x => x.Name).HasMaxLength(SalesVisitReportRules.BrandNameMax).IsRequired();
        b.HasIndex(x => x.PublicId).HasDatabaseName("UX_CompetitorBrand_PublicId").IsUnique();
        b.HasIndex(x => new { x.TenantId, x.Name }).HasDatabaseName("UX_CompetitorBrand_Name").IsUnique();
    }
}
