using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Teikem.Domain.Identity;
using Teikem.Domain.Security;
using Teikem.Domain.Tenancy;

namespace Teikem.Infrastructure.Persistence.Configurations;

public sealed class ApplicationUserConfiguration : IEntityTypeConfiguration<ApplicationUser>
{
    public void Configure(EntityTypeBuilder<ApplicationUser> b)
    {
        b.ToTable("AspNetUsers");
        b.Property(u => u.FullName).HasMaxLength(150);
        b.Property(u => u.PhoneNumber).HasMaxLength(50);
        b.Property(u => u.PreferredLang).HasMaxLength(2).IsRequired();   // 2026-12-02 mensajes bilingües: NVARCHAR(2) NOT NULL DEFAULT 'es' (CHECK CK_AspNetUsers_PreferredLang en el SQL)
        b.HasOne(u => u.DefaultTenant).WithMany().HasForeignKey(u => u.DefaultTenantId);
        b.HasOne(u => u.UserKind).WithMany().HasForeignKey(u => u.UserKindLookupId);
        b.HasMany(u => u.Memberships).WithOne(m => m.User).HasForeignKey(m => m.UserId);
    }
}

public sealed class TenantConfiguration : IEntityTypeConfiguration<Tenant>
{
    public void Configure(EntityTypeBuilder<Tenant> b)
    {
        b.ToTable("Tenant");
        b.Property(t => t.CodDefaultCommissionPct).HasColumnType("decimal(5,2)");   // Lote 86
        b.Property(t => t.SalesShippingCharge).HasColumnType("decimal(18,2)");   // Lote 222
        b.Property(t => t.SalesShippingFreeFrom).HasColumnType("decimal(18,2)");
        b.Property(t => t.OfferFinePrintDefault).HasMaxLength(Teikem.Domain.Sales.OfferFlyerCodes.MaxFinePrintLength);   // 2026-12-23: shopper
        b.Property(t => t.QuickBooksReceivableAccount).HasMaxLength(159);   // Lote 225
        b.Property(t => t.QuickBooksSalesAccount).HasMaxLength(159);
        b.Property(t => t.QuickBooksCostAccount).HasMaxLength(159);
        b.Property(t => t.QuickBooksInventoryAccount).HasMaxLength(159);
        b.Property(t => t.QuickBooksTaxAccount).HasMaxLength(159);
        b.Property(t => t.QuickBooksTaxItem).HasMaxLength(31);
        b.Property(t => t.QuickBooksShippingItem).HasMaxLength(31);
        b.Property(t => t.QuickBooksDiscountItem).HasMaxLength(31);   // 2026-12-30: descuento por paquete
        b.Property(t => t.QuickBooksDiscountAccount).HasMaxLength(159);
        b.Property(t => t.QuickBooksTermsJson).HasMaxLength(2000);
        b.Property(t => t.QuickBooksPurchaseOrderAccount).HasMaxLength(159);   // Lote 246
        b.Property(t => t.QuickBooksTaxItemsJson).HasMaxLength(2000);   // Lote 259: ítem de impuesto por componente
        b.Property(t => t.DocExpiryThresholdDays).HasMaxLength(60).IsRequired();   // Lote 248 (CHECK CK_Tenant_DocExpiryThresholdDays en el SQL)
        b.Property(t => t.SalesChangeApprovalMode).HasMaxLength(12).IsRequired();   // Lote 249 (CHECK CK_Tenant_SalesChangeApproval en el SQL)
        b.Property(t => t.SalesChangeApprovalAmount).HasColumnType("decimal(18,2)");
        b.Property(t => t.OverdueGuardMode).HasMaxLength(10).IsRequired();   // Lote 257 (CHECK CK_Tenant_OverdueGuard en el SQL)
        b.Property(t => t.OverdueMinAmount).HasColumnType("decimal(18,2)");
        b.Property(t => t.SalesSubmitReauthMode).HasMaxLength(16).IsRequired();   // Lote 261 (CHECK CK_Tenant_SalesSubmitReauthMode en el SQL)
        b.Property(t => t.SalesDispatchMode).HasColumnType("varchar(10)").IsRequired();   // Lote 263 (DEFAULT 'BATCH'; CHECK CK_Tenant_SalesDispatchMode en el SQL)
        b.Property(t => t.SalesOfflineMaxAgeHours).IsRequired();   // Lote 266 (DEFAULT 72; CHECK CK_Tenant_SalesOfflineMaxAgeHours 1..720 en el SQL)
        b.Property(t => t.ReceiptBackdateDays).IsRequired();   // Lote 269 (DEFAULT 7; CHECK CK_Tenant_ReceiptBackdateDays 0..365 en el SQL)
        b.HasKey(t => t.TenantId);
        b.Property(t => t.PublicId).HasDefaultValueSql("NEWID()");
        b.Property(t => t.Name).HasMaxLength(200).IsRequired();
        b.Property(t => t.PhoneNumber).HasMaxLength(30);   // 2026-10-26
        b.Property(t => t.CustomDomain).HasMaxLength(253);   // 2026-10-22
        b.Property(t => t.Subdomain).HasMaxLength(63);   // 2026-10-22
        b.HasIndex(t => t.CustomDomain).IsUnique().HasFilter("[CustomDomain] IS NOT NULL").HasDatabaseName("UX_Tenant_CustomDomain");
        b.HasIndex(t => t.Subdomain).IsUnique().HasFilter("[Subdomain] IS NOT NULL").HasDatabaseName("UX_Tenant_Subdomain");
        b.Property(t => t.LegalName).HasMaxLength(250);
        b.Property(t => t.TaxId).HasMaxLength(50);
        b.Property(t => t.DefaultLangCode).HasColumnType("char(2)").IsRequired();
        // Región y formatos (2026-10): 1:1 con dbo.Tenant; los valores permitidos son los CHECK (TenantFormatRules).
        b.Property(t => t.RegionCode).HasColumnType("char(2)").IsRequired();
        b.Property(t => t.TimeZoneId).HasColumnType("varchar(64)").IsRequired();
        b.Property(t => t.CurrencyCode).HasColumnType("char(3)").IsRequired();
        b.Property(t => t.CurrencySymbol).HasMaxLength(3).IsRequired();
        b.Property(t => t.CurrencySymbolPosition).HasColumnType("char(1)").IsRequired();
        b.Property(t => t.CurrencyDecimals).HasColumnType("tinyint");
        b.Property(t => t.RotationMethod).HasColumnType("varchar(10)").IsRequired();
        b.Property(t => t.RotationMethodNoLot).HasColumnType("varchar(10)").IsRequired();   // 2026-10-20
        b.Property(t => t.ReceiptRequirement).HasColumnType("varchar(15)").IsRequired();   // 2026-10-20 Lote 149
        b.Property(t => t.ValuationMethod).HasColumnType("varchar(10)").IsRequired();   // 2026-10-20 Lote 148
        b.Property(t => t.DispatchRequirement).HasColumnType("varchar(15)").IsRequired();   // 2026-10-20 Lote 145
        b.Property(t => t.RotationEnforcement).HasColumnType("varchar(10)").IsRequired();   // 2026-10-20
        b.Property(t => t.SalesBillingTrigger).HasColumnType("varchar(12)").IsRequired();   // Lote 72
        b.Property(t => t.DateOrder).HasColumnType("char(3)").IsRequired();
        b.Property(t => t.DateSeparator).HasColumnType("char(1)").IsRequired();
        b.Property(t => t.TimeFormat).HasColumnType("tinyint");
        b.Property(t => t.WeekStartDay).HasColumnType("tinyint");
        b.Property(t => t.ThousandsSeparator).HasMaxLength(1).IsRequired();
        b.Property(t => t.DecimalSeparator).HasColumnType("char(1)").IsRequired();
        b.Property(t => t.PhoneCountryCode).HasColumnType("varchar(5)").IsRequired();
        b.Property(t => t.PhoneMask).HasColumnType("varchar(30)").IsRequired();
        b.Property(t => t.CountExpectedReveal).HasColumnType("varchar(6)").IsRequired();
        b.Property(t => t.CountRecountTolerancePct).HasColumnType("decimal(5,2)");
        // Despacho manual (2026-10-11 b): motivo por default (INT NULL, FK_Tenant_DefaultManualIssueReason a LookupCode).
        b.Property(t => t.DefaultManualIssueReasonLookupId).HasColumnName("DefaultManualIssueReasonLookupId");
        b.Property(t => t.RowVersion).IsRowVersion();
        b.HasMany(t => t.Holidays).WithOne(h => h.Tenant).HasForeignKey(h => h.TenantId);
        b.HasMany(t => t.Modules).WithOne(m => m.Tenant).HasForeignKey(m => m.TenantId);
    }
}

public sealed class TenantHolidayConfiguration : IEntityTypeConfiguration<TenantHoliday>
{
    public void Configure(EntityTypeBuilder<TenantHoliday> b)
    {
        b.ToTable("TenantHoliday");
        b.HasKey(h => h.TenantHolidayId);
        b.Property(h => h.Name).HasMaxLength(120).IsRequired();
        b.Property(h => h.HolidayDate).HasColumnType("date");
        b.HasIndex(h => new { h.TenantId, h.HolidayDate }).IsUnique();
    }
}

/// <summary>IP preferida / red de confianza de la compañía (dbo.TenantTrustedNetwork, 2026-10-12): una IP o rango por fila; el rango normalizado es único por compañía.</summary>
public sealed class TenantTrustedNetworkConfiguration : IEntityTypeConfiguration<TenantTrustedNetwork>
{
    public void Configure(EntityTypeBuilder<TenantTrustedNetwork> b)
    {
        b.ToTable("TenantTrustedNetwork");
        b.HasKey(n => n.TenantTrustedNetworkId);
        b.Property(n => n.Name).HasMaxLength(100).IsRequired();
        b.Property(n => n.Cidr).HasColumnType("varchar(50)").IsRequired();
        b.Property(n => n.Note).HasMaxLength(300);
        b.HasIndex(n => n.PublicId).IsUnique().HasDatabaseName("UX_TenantTrustedNetwork_PublicId");
        b.HasIndex(n => new { n.TenantId, n.Cidr }).IsUnique().HasDatabaseName("UQ_TenantTrustedNetwork");
    }
}

/// <summary>Logos de la marca por compañía (1:1 con dbo.TenantBrandLogo): una fila por (compañía, ranura).</summary>
public sealed class TenantBrandLogoConfiguration : IEntityTypeConfiguration<TenantBrandLogo>
{
    public void Configure(EntityTypeBuilder<TenantBrandLogo> b)
    {
        b.ToTable("TenantBrandLogo");
        b.HasKey(l => l.TenantBrandLogoId);
        b.Property(l => l.Slot).HasColumnType("varchar(20)").IsRequired();
        b.Property(l => l.ContentType).HasColumnType("varchar(40)").IsRequired();
        b.Property(l => l.ContentHash).HasColumnType("char(64)").IsRequired();
        b.Property(l => l.Content).HasColumnType("varbinary(max)").IsRequired();
        b.HasIndex(l => new { l.TenantId, l.Slot }).IsUnique().HasDatabaseName("UQ_TenantBrandLogo");
        b.HasOne(l => l.Tenant).WithMany().HasForeignKey(l => l.TenantId);
    }
}

public sealed class ModuleDefinitionConfiguration : IEntityTypeConfiguration<ModuleDefinition>
{
    public void Configure(EntityTypeBuilder<ModuleDefinition> b)
    {
        b.ToTable("ModuleDefinition");
        b.HasKey(m => m.ModuleKey);
        b.Property(m => m.ModuleKey).HasColumnType("varchar(40)");
        b.Property(m => m.DependsOnModuleKey).HasColumnType("varchar(40)");
        b.Property(m => m.Name).HasMaxLength(120).IsRequired();
        b.Property(m => m.NameEn).HasMaxLength(120).IsRequired();
        b.Property(m => m.Description).HasMaxLength(300);
        b.Property(m => m.Category).HasMaxLength(40).IsRequired();
        b.HasOne(m => m.DependsOn).WithMany().HasForeignKey(m => m.DependsOnModuleKey);
    }
}

public sealed class TenantModuleConfiguration : IEntityTypeConfiguration<TenantModule>
{
    public void Configure(EntityTypeBuilder<TenantModule> b)
    {
        b.ToTable("TenantModule");
        b.HasKey(m => new { m.TenantId, m.ModuleKey });
        b.Property(m => m.ModuleKey).HasColumnType("varchar(40)");
        b.HasOne(m => m.Module).WithMany().HasForeignKey(m => m.ModuleKey);
    }
}
