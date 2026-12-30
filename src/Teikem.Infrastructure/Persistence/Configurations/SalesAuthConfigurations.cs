using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Teikem.Domain.Clients;
using Teikem.Domain.Sales;

namespace Teikem.Infrastructure.Persistence.Configurations;

// Lote 258 — autorización de ventas a clientes con facturas vencidas. Mapeo 1:1 con la sección «2026-12-08 — Lote 258» de logistica-db-update.sql. Los CHECK
// (tipo, estados, rangos) viven también en el SQL; aquí quedan los largos, la precisión y los índices para que el modelo coincida.

public sealed class SalesOrderAuthRequestConfiguration : IEntityTypeConfiguration<SalesOrderAuthRequest>
{
    public void Configure(EntityTypeBuilder<SalesOrderAuthRequest> b)
    {
        b.ToTable("SalesOrderAuthRequest");
        b.HasKey(x => x.SalesOrderAuthRequestId);
        b.Property(x => x.PublicId).HasDefaultValueSql("NEWID()").ValueGeneratedOnAdd();
        b.Property(x => x.Kind).HasMaxLength(20).IsRequired();
        b.Property(x => x.Status).HasMaxLength(20).IsRequired();
        b.Property(x => x.RequestNote).HasMaxLength(500);
        b.Property(x => x.DecisionNote).HasMaxLength(500);
        b.Property(x => x.OverdueAmount).HasColumnType("decimal(18,2)");
        b.Property(x => x.OrderTotal).HasColumnType("decimal(18,2)");
        b.HasIndex(x => x.PublicId).HasDatabaseName("UX_SalesOrderAuthRequest_PublicId").IsUnique();
        // 2026-12-15: una pendiente por orden Y por clase (vencido y término de pago a la vez)
        b.HasIndex(x => new { x.SalesOrderId, x.Kind }).IsUnique().HasFilter("[Status] = N'PENDING'").HasDatabaseName("UX_SalesOrderAuthRequest_Pending");
        b.HasIndex(x => new { x.TenantId, x.Status, x.ExpiresAtUtc }).HasDatabaseName("IX_SalesOrderAuthRequest_Status");
        b.HasIndex(x => new { x.TenantId, x.RequestedBy, x.RequestedAtUtc }).HasDatabaseName("IX_SalesOrderAuthRequest_RequestedBy");
        b.HasOne<SalesOrder>().WithMany().HasForeignKey(x => x.SalesOrderId).OnDelete(DeleteBehavior.NoAction);
        b.HasOne<Client>().WithMany().HasForeignKey(x => x.ClientId).OnDelete(DeleteBehavior.NoAction);
        b.HasOne<ClientOverdueAuthorization>().WithMany().HasForeignKey(x => x.ClientAuthorizationId).OnDelete(DeleteBehavior.NoAction);
    }
}

/// <summary>2026-12-30 — firma para editar la orden de otro vendedor (sección «Editar la orden de otro vendedor» de logistica-db-update.sql).</summary>
public sealed class SalesOrderEditSignatureConfiguration : IEntityTypeConfiguration<SalesOrderEditSignature>
{
    public void Configure(EntityTypeBuilder<SalesOrderEditSignature> b)
    {
        b.ToTable("SalesOrderEditSignature");
        b.HasKey(x => x.SalesOrderEditSignatureId);
        b.HasIndex(x => new { x.SalesOrderId, x.UserId, x.ExpiresAtUtc }).HasDatabaseName("IX_SalesOrderEditSignature_Order");
        b.HasOne<SalesOrder>().WithMany().HasForeignKey(x => x.SalesOrderId).OnDelete(DeleteBehavior.NoAction);
    }
}

public sealed class ClientOverdueAuthorizationConfiguration : IEntityTypeConfiguration<ClientOverdueAuthorization>
{
    public void Configure(EntityTypeBuilder<ClientOverdueAuthorization> b)
    {
        b.ToTable("ClientOverdueAuthorization");
        b.HasKey(x => x.ClientOverdueAuthorizationId);
        b.Property(x => x.PublicId).HasDefaultValueSql("NEWID()").ValueGeneratedOnAdd();
        b.Property(x => x.ValidUntil).HasColumnType("date");
        b.Property(x => x.MaxAmount).HasColumnType("decimal(18,2)");
        b.Property(x => x.UsedAmount).HasColumnType("decimal(18,2)");
        b.Property(x => x.Note).HasMaxLength(500);
        b.Property(x => x.RevokeNote).HasMaxLength(500);
        b.HasIndex(x => x.PublicId).HasDatabaseName("UX_ClientOverdueAuthorization_PublicId").IsUnique();
        b.HasIndex(x => new { x.TenantId, x.ClientId }).IsUnique().HasFilter("[RevokedAtUtc] IS NULL AND [IsActive] = 1").HasDatabaseName("UX_ClientOverdueAuthorization_Open");
        b.HasIndex(x => new { x.TenantId, x.ClientId, x.GrantedAtUtc }).HasDatabaseName("IX_ClientOverdueAuthorization_Client");
        b.HasOne<Client>().WithMany().HasForeignKey(x => x.ClientId).OnDelete(DeleteBehavior.NoAction);
    }
}

public sealed class UserOverdueAuthLimitConfiguration : IEntityTypeConfiguration<UserOverdueAuthLimit>
{
    public void Configure(EntityTypeBuilder<UserOverdueAuthLimit> b)
    {
        b.ToTable("UserOverdueAuthLimit");
        b.HasKey(x => x.UserOverdueAuthLimitId);
        b.Property(x => x.MaxAmount).HasColumnType("decimal(18,2)");
        b.HasIndex(x => new { x.TenantId, x.UserId }).IsUnique().HasDatabaseName("UX_UserOverdueAuthLimit_User");
    }
}
