using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Teikem.Domain.Sales;

namespace Teikem.Infrastructure.Persistence.Configurations;

// Lote 229 — ofertas. Mapeo 1:1 con la sección «2026-11-09 — Lote 229» de Diseño/logistica-db-update.sql.

public sealed class OfferConfiguration : IEntityTypeConfiguration<Offer>
{
    public void Configure(EntityTypeBuilder<Offer> b)
    {
        b.ToTable("Offer");
        b.HasKey(o => o.OfferId);
        b.Property(o => o.PublicId).HasDefaultValueSql("NEWID()").ValueGeneratedOnAdd();
        b.Property(o => o.Name).HasMaxLength(OfferCodes.MaxNameLength).IsRequired();
        b.Property(o => o.ValidFrom).HasColumnType("date");
        b.Property(o => o.ValidTo).HasColumnType("date");
        b.Property(o => o.Notes).HasMaxLength(OfferCodes.MaxNotesLength);
        b.Property(o => o.FinePrint).HasMaxLength(OfferFlyerCodes.MaxFinePrintLength);   // 2026-12-23: shopper de la oferta
        b.Property(o => o.FlyerTitle).HasMaxLength(OfferFlyerCodes.MaxTitleLength);
        b.Property(o => o.RowVersion).IsRowVersion();
        b.HasOne<Teikem.Domain.Files.StoredFile>().WithMany().HasForeignKey(o => o.ImageFileId).OnDelete(DeleteBehavior.NoAction);
        b.HasMany(o => o.Items).WithOne().HasForeignKey(i => i.OfferId).OnDelete(DeleteBehavior.NoAction);
        b.HasMany(o => o.Clients).WithOne().HasForeignKey(c => c.OfferId).OnDelete(DeleteBehavior.NoAction);
        // Lote 247: público de la oferta (ALL / INCLUDE / EXCLUDE; CK_Offer_AudienceMode en la base lo ata a AppliesToAll) y cadenas incluidas o excluidas
        b.Property(o => o.AudienceMode).HasMaxLength(10).IsRequired().HasDefaultValue(OfferAudienceModes.All);
        b.HasMany(o => o.Chains).WithOne().HasForeignKey(c => c.OfferId).OnDelete(DeleteBehavior.NoAction);
        b.HasIndex(o => o.PublicId).IsUnique().HasDatabaseName("UQ_Offer_PublicId");
        b.HasIndex(o => new { o.TenantId, o.IsActive, o.IsPublished }).HasDatabaseName("IX_Offer_Tenant");
    }
}

public sealed class OfferItemConfiguration : IEntityTypeConfiguration<OfferItem>
{
    public void Configure(EntityTypeBuilder<OfferItem> b)
    {
        b.ToTable("OfferItem");
        b.HasKey(i => i.OfferItemId);
        b.Property(i => i.Price).HasColumnType("decimal(18,4)");
        b.Property(i => i.PackQty).HasColumnType("decimal(18,3)");   // 2026-12-30: precio por paquete (CK_OfferItem_Pack y CK_OfferItem_PackOnly en el SQL)
        b.Property(i => i.PackPrice).HasColumnType("decimal(18,4)");
        b.Property(i => i.PriceText).HasMaxLength(OfferFlyerCodes.MaxPriceTextLength);   // 2026-12-23: textos libres del renglón en el shopper
        b.Property(i => i.FinePrint).HasMaxLength(OfferFlyerCodes.MaxItemFinePrintLength);
        b.Property(i => i.Highlight).HasMaxLength(OfferFlyerCodes.MaxHighlightLength);
        b.HasOne<Teikem.Domain.Wms.Product>().WithMany().HasForeignKey(i => i.ProductId).OnDelete(DeleteBehavior.NoAction);
        b.HasOne<Teikem.Domain.Files.StoredFile>().WithMany().HasForeignKey(i => i.ImageFileId).OnDelete(DeleteBehavior.NoAction);
        b.HasIndex(i => new { i.OfferId, i.ProductId }).IsUnique().HasFilter("[IsActive] = 1").HasDatabaseName("UX_OfferItem_Product");
        b.HasIndex(i => new { i.TenantId, i.ProductId }).HasDatabaseName("IX_OfferItem_Product");
    }
}

public sealed class OfferClientConfiguration : IEntityTypeConfiguration<OfferClient>
{
    public void Configure(EntityTypeBuilder<OfferClient> b)
    {
        b.ToTable("OfferClient");
        b.HasKey(c => c.OfferClientId);
        b.HasOne<Teikem.Domain.Clients.Client>().WithMany().HasForeignKey(c => c.ClientId).OnDelete(DeleteBehavior.NoAction);
        b.HasIndex(c => new { c.OfferId, c.ClientId }).IsUnique().HasFilter("[IsActive] = 1").HasDatabaseName("UX_OfferClient_Client");
        b.HasIndex(c => new { c.TenantId, c.ClientId }).HasDatabaseName("IX_OfferClient_Client");
    }
}

/// <summary>Lote 247 — cadena incluida o excluida de una oferta (FK compuestas por compañía en la base: FK_OfferChain_Offer y FK_OfferChain_Chain).</summary>
public sealed class OfferChainConfiguration : IEntityTypeConfiguration<OfferChain>
{
    public void Configure(EntityTypeBuilder<OfferChain> b)
    {
        b.ToTable("OfferChain");
        b.HasKey(c => c.OfferChainId);
        b.HasOne<Teikem.Domain.Clients.ClientChain>().WithMany().HasForeignKey(c => c.ChainId).OnDelete(DeleteBehavior.NoAction);
        b.HasIndex(c => new { c.OfferId, c.ChainId }).IsUnique().HasFilter("[IsActive] = 1").HasDatabaseName("UX_OfferChain_Chain");
        b.HasIndex(c => new { c.TenantId, c.ChainId }).HasDatabaseName("IX_OfferChain_Chain");
    }
}
