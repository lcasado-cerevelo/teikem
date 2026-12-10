# Lote 272 — Vistas de sistema del Kárdex por la fecha efectiva

Fecha: 2026-12-10. Pedido de Luis: «actualizar los reportes» para que, después del Lote 269 (fecha del documento), las vistas de sistema del Kárdex usen la **fecha efectiva** del movimiento. Rama `master`, sin commit. Solo servidor y base: ninguna pantalla cambió de código.

## Qué se construyó

| Capa | Qué | Dónde |
|---|---|---|
| Base de datos | Sección **2026-12-10 (Lote 272)** al final de `Diseño/logistica-db-update.sql`, marca `L272_REPORT_EFFECTIVE_DATE` (una sola vez): `UPDATE` de `ColumnsJson` y `SortJson` de las vistas de sistema `Kárdex de movimientos` y `Ajustes de inventario` (fuente `INVENTORY_TRANSACTION`, `IsSystem = 1`) **solo si conservan exactamente la definición original**. Primera columna y orden = `EffectiveAtUtc` («Fecha y hora»), desempate `CreatedAtUtc` descendente; `CreatedAtUtc` («Registrado el») queda al final, después de Usuario. Nombre, descripción, filtro y agrupación sin cambio. Sin estructura ni permisos. `estructura.sql` y `seed.sql` intactos | `Diseño/logistica-db-update.sql` |
| Siembra (compañías nuevas) | `SystemAnalyticsSeeder` siembra las dos vistas con la misma definición (constantes públicas `KardexColumns`, `AdjustmentsColumns`, `EffectiveDateSort`), para que una compañía creada después de `db-update` quede igual que las existentes | `src/Teikem.Infrastructure/Seeding/SystemAnalyticsSeeder.cs` |
| Pruebas | `Lote272ReportEffectiveDateSqlTests` (SQL Server real, 2): (a) la sección corre dos veces sin cambiar nada (ni `UpdatedAtUtc`), deja las dos vistas idénticas a lo que siembra el seeder y no toca una vista de compañía con el mismo nombre y definición ni una de sistema con otro orden; (b) en una compañía sembrada con el seeder real, un recibo con fecha de ayer capturado después de uno de hoy sale al final del Kárdex (fecha efectiva = ayer 23:59:59 de Puerto Rico, registrado el más reciente), con `EffectiveAtUtc` primera columna y `CreatedAtUtc` última | `tests/Teikem.Tests/Lote272ReportEffectiveDateSqlTests.cs` |
| Manual | Capítulo 76 §10.3 (es y en): qué vistas cambiaron | `docs/manual/76-fecha-del-documento.md`, `docs/manual/en/76-fecha-del-documento.md` |

## Revisión de otras vistas e indicadores de sistema (lo encontrado)

- **Cambiadas**: `Kárdex de movimientos` y `Ajustes de inventario` (las únicas de sistema que mostraban u ordenaban por `CreatedAtUtc` de movimientos).
- **Sin cambio (ya van por la fecha efectiva)**: `Movimientos por tipo y producto` (agrupada, sin columna de fecha; el rango usa el `DateField` de la fuente, `EffectiveAtUtc` desde el Lote 269); indicadores `Movimientos registrados` y `Unidades recibidas` y gráficos `Movimientos por tipo`, `Movimientos por usuario`, `Movimientos por día` (campo `Date` = día local de la fecha efectiva) y `Movimientos de inventario por tipo`: todos por rango del `DateField`, ningún filtro por `CreatedAtUtc`.
- **Sin cambio (ya es la fecha efectiva)**: `Recepciones con diferencia` (fuente `RECEIPT`) muestra y ordena por `ReceivedAtUtc`, que desde el Lote 269 es la fecha efectiva del recibo (`ConfirmedAtUtc` es «Registrado el»).
- Ninguna vista, indicador o gráfico de sistema filtra por `CreatedAtUtc`/`ReceivedAtUtc` en su `FilterJson` (revisados el seeder, `seed.sql` y `update.sql`).

## Cómo se probó

- `dotnet build tests/Teikem.Tests`: sin errores.
- `dotnet test` filtrado con `TEIKEM_TEST_SQLSERVER` (`Lote272`, `AnalyticsSeedFields`, `FrozenSqlTests`, `SeededAnalyticsNameLanguage`, `WmsDataSourceTests`, `Lote269ReceiptDateSqlTests`): **46 de 46**, 0 omitidas. Sin suite completa (pedido del dueño: uso semanal limitado).
- `cd web-app && npm run check:parity` OK; `npm run help:index` regeneró los índices de Kemi.
- Sin correo, sin API levantado, sin Playwright (no cambió ninguna pantalla).

## Decisiones a revisar

1. **«Registrado el» al final** (después de Usuario), no junto a la fecha: «columna secundaria» se leyó como menos prominente; se lee «Usuario · Registrado el». Moverla es cambiar `KardexColumns`/`AdjustmentsColumns` y una sección nueva.
2. **Desempate por `CreatedAtUtc` descendente**: los recibos fechados a días anteriores quedan todos a las 23:59:59 de ese día; entre ellos sale primero lo registrado más tarde.
3. **Protección de personalizaciones**: las vistas de sistema no se editan por API, pero el `UPDATE` exige además la definición original exacta (`ColumnsJson` y `SortJson`), `IsSystem = 1`, la fuente y el nombre; las vistas propias de cada compañía (copias incluidas) no se tocan, aunque sigan con `CreatedAtUtc`.
4. **Seeder también cambiado**: el encargo hablaba solo de la sección SQL; sin el cambio del seeder, toda compañía creada después volvería a nacer con `CreatedAtUtc`.
5. La base de desarrollo local (`Teikem`) no se actualizó a mano: la sección se aplica con el próximo `db-update`.
