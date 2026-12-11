# Lote 273 — Los vendedores ven los consignatarios del cliente (permiso `locations.read`)

Fecha: 2026-12-11. Pedido de Luis. En «Nuevo pedido» → «Entrega» → «¿A dónde?» el vendedor solo veía la **dirección física** del cliente (la dirección de tipo corporativo, que casi ningún cliente trae: en la simulación, 1 de 711) y, para escoger OTRA dirección de entrega del cliente, necesita `locations.read` («Ver consignatarios»), que los roles de ventas no traían. Resultado: «El cliente no tiene dirección física: escoge otra o márcalo como recogido.» y no se podía entregar.

- **Plantillas del código** (`PermissionCatalog`): `locations.read` se agrega a `Sales`, `SalesOffice` y `SalesSupervisor` (compañías nuevas).
- **SQL** (sección «2026-12-11 (Lote 273)» al final de `Diseño/logistica-db-update.sql`, marca `L273_SALES_LOCATIONS_READ`, una sola vez, solo agrega): `locations.read` a las plantillas y a los roles ya clonados de cada compañía con esos nombres o que ya tengan `sales.create`.
- **Probado:** SQL dos veces en una copia del respaldo (Sales, SalesOffice y SalesSupervisor quedan con el permiso; la marca queda una vez); 931 pruebas filtradas (permisos, plantillas de rol, SQL congelado y lotes 260/266/271).
- **No se tocó** la pantalla ni el servidor de pedidos: la app ya mostraba las otras direcciones cuando la persona tiene el permiso. Hay que salir y volver a entrar en la app para que tome el permiso.
