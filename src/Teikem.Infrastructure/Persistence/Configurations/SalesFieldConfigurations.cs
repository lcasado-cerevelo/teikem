using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Teikem.Domain.Clients;
using Teikem.Domain.Sales;

namespace Teikem.Infrastructure.Persistence.Configurations;

// Lote 256 — ruta del vendedor en campo. Mapeo 1:1 con la sección «2026-12-04 — Lote 256» de logistica-db-update.sql. Los CHECK (modo, motivo de cierre, origen,
// rangos de coordenadas) y el índice único filtrado de la jornada abierta viven también en el SQL; aquí quedan documentados para que el modelo coincida.

public sealed class SalesFieldSessionConfiguration : IEntityTypeConfiguration<SalesFieldSession>
{
    public void Configure(EntityTypeBuilder<SalesFieldSession> b)
    {
        b.ToTable("SalesFieldSession");
        b.HasKey(x => x.SalesFieldSessionId);
        b.Property(x => x.PublicId).HasDefaultValueSql("NEWID()").ValueGeneratedOnAdd();
        b.Property(x => x.Mode).HasMaxLength(10).IsRequired();
        b.Property(x => x.EndReason).HasMaxLength(20);
        b.Property(x => x.StartLat).HasPrecision(9, 6);
        b.Property(x => x.StartLng).HasPrecision(9, 6);
        b.Property(x => x.EndLat).HasPrecision(9, 6);
        b.Property(x => x.EndLng).HasPrecision(9, 6);
        b.HasIndex(x => x.PublicId).HasDatabaseName("UX_SalesFieldSession_PublicId").IsUnique();
        b.HasIndex(x => new { x.TenantId, x.UserId }).HasDatabaseName("UX_SalesFieldSession_Open").IsUnique().HasFilter("[EndedAtUtc] IS NULL AND [IsActive] = 1");
        b.HasIndex(x => new { x.TenantId, x.StartedAtUtc }).HasDatabaseName("IX_SalesFieldSession_Started");
        b.HasOne<SalesRep>().WithMany().HasForeignKey(x => x.SalesRepId).OnDelete(DeleteBehavior.NoAction);
    }
}

public sealed class SalesFieldPingConfiguration : IEntityTypeConfiguration<SalesFieldPing>
{
    public void Configure(EntityTypeBuilder<SalesFieldPing> b)
    {
        b.ToTable("SalesFieldPing");
        b.HasKey(x => x.SalesFieldPingId);
        b.Property(x => x.Latitude).HasPrecision(9, 6);
        b.Property(x => x.Longitude).HasPrecision(9, 6);
        b.Property(x => x.AccuracyM).HasPrecision(8, 1);
        b.Property(x => x.SpeedMps).HasPrecision(8, 2);
        b.HasIndex(x => new { x.SalesFieldSessionId, x.CapturedAtUtc }).HasDatabaseName("IX_SalesFieldPing_Session");
        b.HasIndex(x => new { x.TenantId, x.CapturedAtUtc }).HasDatabaseName("IX_SalesFieldPing_Captured");
        b.HasOne<SalesFieldSession>().WithMany().HasForeignKey(x => x.SalesFieldSessionId).OnDelete(DeleteBehavior.NoAction);
    }
}

public sealed class SalesFieldVisitConfiguration : IEntityTypeConfiguration<SalesFieldVisit>
{
    public void Configure(EntityTypeBuilder<SalesFieldVisit> b)
    {
        b.ToTable("SalesFieldVisit");
        b.HasKey(x => x.SalesFieldVisitId);
        b.Property(x => x.PublicId).HasDefaultValueSql("NEWID()").ValueGeneratedOnAdd();
        b.Property(x => x.Latitude).HasPrecision(9, 6);
        b.Property(x => x.Longitude).HasPrecision(9, 6);
        b.Property(x => x.AccuracyM).HasPrecision(8, 1);
        b.Property(x => x.Source).HasMaxLength(10).IsRequired();
        b.Property(x => x.PrevClientLat).HasPrecision(9, 6);
        b.Property(x => x.PrevClientLng).HasPrecision(9, 6);
        b.Property(x => x.Note).HasMaxLength(500);
        b.Property(x => x.TimeSource).HasMaxLength(10);   // 2026-12-15 (requerimiento 12): MANUAL = horas corregidas; CK_SalesFieldVisit_TimeSource en SQL
        b.HasIndex(x => x.PublicId).HasDatabaseName("UX_SalesFieldVisit_PublicId").IsUnique();
        b.HasIndex(x => new { x.SalesFieldSessionId, x.ArrivedAtUtc }).HasDatabaseName("IX_SalesFieldVisit_Session");
        b.HasIndex(x => new { x.TenantId, x.ClientId, x.ArrivedAtUtc }).HasDatabaseName("IX_SalesFieldVisit_Client");
        b.HasOne<SalesFieldSession>().WithMany().HasForeignKey(x => x.SalesFieldSessionId).OnDelete(DeleteBehavior.NoAction);
        b.HasOne<Client>().WithMany().HasForeignKey(x => x.ClientId).OnDelete(DeleteBehavior.NoAction);
    }
}
