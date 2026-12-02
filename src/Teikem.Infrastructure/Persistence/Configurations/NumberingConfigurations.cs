using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Teikem.Domain.Numbering;

namespace Teikem.Infrastructure.Persistence.Configurations;

// Lote 250 — numeración de los documentos de la compañía. La tabla, el único y el CHECK los crea la sección «2026-12-02 — Lote 250» de update.sql.

public sealed class TenantNumberingConfiguration : IEntityTypeConfiguration<TenantNumbering>
{
    public void Configure(EntityTypeBuilder<TenantNumbering> b)
    {
        b.ToTable("TenantNumbering");
        b.HasKey(n => n.TenantNumberingId);
        b.Property(n => n.Kind).HasColumnType("varchar(20)").HasMaxLength(20).IsRequired();
        b.Property(n => n.Pattern).HasMaxLength(TenantNumberingCodes.PatternMaxLength).IsRequired();
        b.Property(n => n.ResetPeriod).HasColumnType("varchar(10)").HasMaxLength(TenantNumberingCodes.ResetMaxLength).IsRequired().HasDefaultValueSql("'NEVER'");
        b.HasIndex(n => new { n.TenantId, n.Kind }).IsUnique().HasDatabaseName("UQ_TenantNumbering");
    }
}
