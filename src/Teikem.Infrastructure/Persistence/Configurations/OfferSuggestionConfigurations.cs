using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Teikem.Domain.Sales;

namespace Teikem.Infrastructure.Persistence.Configurations;

// 2026-12-23 — sugerencias de ofertas. Mapeo 1:1 con la sección «2026-12-23 — Sugerencias de ofertas» de Diseño/logistica-db-update.sql.

public sealed class OfferSuggestionSettingConfiguration : IEntityTypeConfiguration<OfferSuggestionSetting>
{
    public void Configure(EntityTypeBuilder<OfferSuggestionSetting> b)
    {
        b.ToTable("OfferSuggestionSetting");
        b.HasKey(x => x.TenantId);
        b.Property(x => x.TenantId).ValueGeneratedNever();
    }
}

public sealed class OfferSuggestionDismissalConfiguration : IEntityTypeConfiguration<OfferSuggestionDismissal>
{
    public void Configure(EntityTypeBuilder<OfferSuggestionDismissal> b)
    {
        b.ToTable("OfferSuggestionDismissal");
        b.HasKey(x => x.OfferSuggestionDismissalId);
        b.Property(x => x.SuggestionType).HasColumnType("varchar(20)").HasMaxLength(20).IsRequired();
        b.Property(x => x.Reason).HasMaxLength(OfferSuggestionCodes.MaxReasonLength);
        b.Property(x => x.DismissedUntil).HasColumnType("date");
        b.HasOne<Teikem.Domain.Wms.Product>().WithMany().HasForeignKey(x => x.ProductId).OnDelete(DeleteBehavior.NoAction);
        b.HasIndex(x => new { x.TenantId, x.ProductId, x.SuggestionType }).IsUnique().HasFilter("[IsActive] = 1").HasDatabaseName("UX_OfferSuggestionDismissal_Active");
    }
}
