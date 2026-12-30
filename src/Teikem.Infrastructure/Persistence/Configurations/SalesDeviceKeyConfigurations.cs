using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Teikem.Domain.Sales;

namespace Teikem.Infrastructure.Persistence.Configurations;

/// <summary>2026-12-30 — llave del teléfono del vendedor. Mapeo 1:1 con la sección «Llave del teléfono» de logistica-db-update.sql.</summary>
public sealed class SalesDeviceKeyConfiguration : IEntityTypeConfiguration<SalesDeviceKey>
{
    public void Configure(EntityTypeBuilder<SalesDeviceKey> b)
    {
        b.ToTable("SalesDeviceKey");
        b.HasKey(x => x.SalesDeviceKeyId);
        b.Property(x => x.PublicId).HasDefaultValueSql("NEWID()").ValueGeneratedOnAdd();
        b.Property(x => x.DeviceId).HasMaxLength(SalesDeviceKeyRules.MaxDeviceId).IsRequired();
        b.Property(x => x.DeviceName).HasMaxLength(SalesDeviceKeyRules.MaxDeviceName).IsRequired();
        b.Property(x => x.PublicKey).HasColumnType("varchar(200)").IsRequired();
        b.Property(x => x.Protection).HasColumnType("varchar(10)").IsRequired();
        b.Property(x => x.RevokedReason).HasColumnType("varchar(20)");
        b.HasIndex(x => x.PublicId).IsUnique().HasDatabaseName("UX_SalesDeviceKey_PublicId");
        b.HasIndex(x => new { x.TenantId, x.UserId, x.DeviceId }).IsUnique().HasFilter("[RevokedAtUtc] IS NULL").HasDatabaseName("UX_SalesDeviceKey_Active");
    }
}
