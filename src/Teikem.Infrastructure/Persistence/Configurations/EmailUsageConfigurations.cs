using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Teikem.Domain.Platform;

namespace Teikem.Infrastructure.Persistence.Configurations;

// 2026-12-17 — correos enviados, límites, avisos y cuenta de Brevo. Mapeo 1:1 con la sección «2026-12-17» de Diseño/logistica-db-update.sql (los CHECK viven
// en SQL; aquí se espejan los índices con el mismo nombre). Sin DbSet en TeikemDbContext: se usan con db.Set<T>().

public sealed class EmailUsageDayConfiguration : IEntityTypeConfiguration<EmailUsageDay>
{
    public void Configure(EntityTypeBuilder<EmailUsageDay> b)
    {
        b.ToTable("EmailUsageDay");
        b.HasKey(x => x.EmailUsageDayId);
        b.Property(x => x.AccountKey).HasMaxLength(80).IsUnicode(false).IsRequired();
        b.Property(x => x.Kind).HasMaxLength(30).IsUnicode(false).IsRequired();
        b.Property(x => x.Channel).HasMaxLength(10).IsUnicode(false).IsRequired();
        b.HasIndex(x => new { x.UsageDate, x.SenderTenantId, x.AccountKey, x.Kind, x.Channel }).IsUnique().HasFilter(null).HasDatabaseName("UX_EmailUsageDay_Key");   // sin filtro: un solo NULL (sin compañía) por clave, como en SQL
        b.HasIndex(x => new { x.SenderTenantId, x.UsageDate }).HasDatabaseName("IX_EmailUsageDay_Tenant");
    }
}

public sealed class EmailUsageLimitConfiguration : IEntityTypeConfiguration<EmailUsageLimit>
{
    public void Configure(EntityTypeBuilder<EmailUsageLimit> b)
    {
        b.ToTable("EmailUsageLimit");
        b.HasKey(x => x.EmailUsageLimitId);
        b.Property(x => x.PublicId).HasDefaultValueSql("NEWID()").ValueGeneratedOnAdd();
        b.Property(x => x.Name).HasMaxLength(100).IsRequired();
        b.Property(x => x.Scope).HasMaxLength(15).IsUnicode(false).IsRequired();
        b.Property(x => x.ScopeAccountKey).HasMaxLength(80).IsUnicode(false);
        b.Property(x => x.Period).HasMaxLength(10).IsUnicode(false).IsRequired();
        b.HasIndex(x => x.PublicId).IsUnique().HasDatabaseName("UX_EmailUsageLimit_PublicId");
        b.HasIndex(x => x.Name).IsUnique().HasFilter("[DeletedAtUtc] IS NULL").HasDatabaseName("UX_EmailUsageLimit_Name");
    }
}

public sealed class EmailUsageAlertConfiguration : IEntityTypeConfiguration<EmailUsageAlert>
{
    public void Configure(EntityTypeBuilder<EmailUsageAlert> b)
    {
        b.ToTable("EmailUsageAlert");
        b.HasKey(x => x.EmailUsageAlertId);
        b.Property(x => x.Period).HasMaxLength(10).IsUnicode(false).IsRequired();
        b.Property(x => x.EmailStatus).HasMaxLength(12).IsUnicode(false).IsRequired();
        b.Property(x => x.EmailError).HasMaxLength(400);
        b.HasIndex(x => new { x.EmailUsageLimitId, x.Period, x.PeriodStart, x.Threshold }).IsUnique().HasDatabaseName("UX_EmailUsageAlert_Once");
        b.HasIndex(x => x.CreatedAtUtc).HasDatabaseName("IX_EmailUsageAlert_Created");
    }
}

public sealed class BrevoAccountSettingConfiguration : IEntityTypeConfiguration<BrevoAccountSetting>
{
    public void Configure(EntityTypeBuilder<BrevoAccountSetting> b)
    {
        b.ToTable("BrevoAccountSetting");
        b.HasKey(x => x.BrevoAccountSettingId);
        b.Property(x => x.ApiKeyVariable).HasMaxLength(67).IsUnicode(false);
        b.HasIndex(x => x.TenantId).IsUnique().HasFilter(null).HasDatabaseName("UX_BrevoAccountSetting_Tenant");   // sin filtro: una sola fila global (NULL)
    }
}
