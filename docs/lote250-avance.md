# Lote 250 — avance (Lote A del plan de numeración de los documentos de la compañía)

Especificación: `docs/plan-numeracion-documentos-compania.md` (v4), sección 3, Lote A. Solo base: sin API ni pantalla (B), sin patrones por cliente (C), sin manual (D).

## Diseño breve

| # | Pieza | Dónde | Estado |
|---|---|---|---|
| 1 | Dominio puro: `NumberTemplate` (analiza, valida y dibuja patrones con `#`, `@`, literales y comodines `{yyyy}` `{yy}` `{MM}` `{dd}` `{HH}` `{mm}` `{ss}` `{client}` `{consignee}`), `NumberResetPeriods` (NEVER/YEAR/MONTH/DAY, clave de período y cobertura), `NumberDocumentCatalog` (los documentos de la compañía con su fábrica, módulo, si admiten `{client}`/`{consignee}`) | `src/Teikem.Domain/Numbering/` | hecho |
| 2 | Entidad `TenantNumbering` + `NumberSequence.PeriodKey` + mapeo + `DbSet`; sección SQL al final de `logistica-db-update.sql` (tabla, columna, único nuevo, CHECK de tipos con `CLAIM`, contador `CLAIM` sembrado tras la última reclamación, columnas a `NVARCHAR(40)`, EntityType) | Domain, Configurations, `TeikemDbContext`, SQL | hecho (db-update dos veces en `Teikem_lote250`: 0 cambios de esquema pendientes, contadores intactos) |
| 3 | `INumberPatternProvider` (fila de la compañía o fábrica, caché corta invalidable) y `INumberSequenceService.NextNumberAsync(kind, NumberContext, ct)` (patrón, período, ámbito por cliente si lleva `{client}`, UPDATE…OUTPUT y, si falta la fila del período, INSERT seguro dentro de la misma transacción); `TenantNumberingService` (guardar patrón, siguiente número solo hacia arriba, restablecer; para el lote B) | `src/Teikem.Infrastructure/Orders/`, `Services/` | hecho |
| 4 | Migración de los ~30 puntos de numeración a `NextNumberAsync` (la reclamación pasa a contador `CLAIM`) | servicios | hecho (compila; pruebas de los servicios en memoria en verde) |
| 5 | Kárdex: el despacho manual se reconoce por `PickBatch.ManualIssueReasonId`, no por `DMA-` | `KardexRules`, `InventoryReadService`, `TraceabilityService`, `WarehouseTaskService` | hecho |
| 6 | Prueba de arquitectura (nadie fuera de la lista blanca usa `*NumberPattern*` ni `NumberFormat.Resolve`) | `tests/Teikem.Tests` | hecho (`NumberingArchitectureTests`) |
| 7 | Pruebas unitarias y con SQL real; build y suite completa | `tests/Teikem.Tests` | pruebas nuevas en verde (129 sin SQL, 13 con SQL real; 331 SQL existentes en verde); suite completa: 7000/7000 en verde con SQL real |
| 8 | `docs/lote250-decisiones.md` | docs | hecho |

Decisión de forma (para no reescribir decenas de constructores y pruebas): `NextNumberAsync` vive en `INumberSequenceService` (los servicios ya lo reciben); su implementación real recibe el proveedor de patrones y el reloj de la compañía como dependencias opcionales.

## Bitácora

- Base aparte `Teikem_lote250` creada con `db-init` ANTES de los cambios (SQL de hoy) y con contadores sembrados (PURCHASE 42, SALESORDER 7, TRIP 13) para comprobar que el `db-update` no los mueve.
