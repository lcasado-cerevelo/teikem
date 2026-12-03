# Lote 254 — el número de paquete no se repite (Lote E de la numeración)

Fecha: 2026-12-03. Pedido de Luis: «has pull y has el lote E» (sobre el análisis del 2026-12-02: paquete con un dato obligatorio que evite el duplicado y reintento por número repetido).

## Qué se construyó

1. **El formato propio del paquete del cliente lleva `{client}` (obligatorio).** `NumberTemplate.ValidateClientPattern(pattern, localNow, kind)`: para `PACKAGE` exige `{client}` (400 «El formato del paquete debe llevar {client}: …» en el campo `packageNumberFormat`); para orden y factura del cliente sigue rechazándolo. `CompanyNumbering.Plan` dibuja el paquete con el código del cliente (`UsesClientCode`). El contador sigue siendo del cliente; la unicidad entre clientes sale del código (único: `UQ_Client_Tenant_Code`).
2. **Un formato de paquete ya guardado sin `{client}` no se rompe:** se sigue usando tal cual, `ClientService.NormalizePattern` no lo rechaza si no se toca (así se puede guardar el resto de la ficha), y la ficha muestra el aviso «El formato de paquete guardado no lleva {client}…».
3. **Número tecleado de una línea con varias piezas: guion antes del número de pieza** (`PieceNumbering.FromTyped`: «A» ×3 → `A-1, A-2, A-3`; antes `A1…`, que chocaba con un «A1» tecleado). Solo afecta envíos nuevos.
4. **Número tecleado repetido: el error dice dónde está.** `OrderService.EnsureTypedPieceNumbersFreeAsync`: 409 «El número de paquete {n} ya está en el envío {orden}.» o «… se repite en este envío.» (antes el genérico del índice único).
5. **El contador se salta los números en uso, para todos los documentos con índice único.** `INumberExistence`/`NumberExistence` (tabla y columna de cada documento sacadas del modelo de EF; 25 tipos) y bucle en `NumberSequenceService.NextNumberAsync` (hasta 25 saltos; luego 409 «No se encontró un número libre para «…» después de 25 intentos…»). El índice único queda de red de seguridad; el reintento reactivo que ya tenía `OrderService` (orden y empaque) no se tocó.
6. **Pantalla (ficha del cliente → Numeración):** ayuda «El formato del paquete tiene que llevar {client}… Ej.: PQT-{client}-#####», aviso del formato antiguo y el texto de arriba corregido («En el número de envío y en la factura {client} no se usa… El paquete sí lleva {client}.»).
7. **Mensajes en inglés** (`Localization/en/numeracion-paquete.json`), manual 58 (es/en) sección 8, FAQ (es/en) con los tres mensajes nuevos.

## Cómo se probó

- `PackageNumberingLote254Tests` (7 de lógica pura) y `PackageNumberingLote254SqlTests` (3 contra SQL Server real: número tecleado repetido con el envío en el mensaje y repetido en dos líneas; contador movido hacia atrás que se salta `ORD-00001` y da `ORD-00002`; dos clientes con el mismo formato `PQT-{client}-####` dan `PQT-C1-0001` y `PQT-C2-0001`).
- Pruebas del área: pedidos, números, piezas, reclamaciones, devoluciones, localización y SQL congelado: 1,531 de 1,531; clientes e importaciones: 734 de 734. Se actualizaron dos expectativas viejas (sufijo `A-1`, texto de ayuda).
- Playwright `web-app/e2e/lote254-paquete.spec.ts` contra un API sin correo (base `Teikem_lote254`, puerto 5084): escritorio y 360 px, español/claro y oscuro e inglés; capturas en `docs/frontend/lote254-capturas/` miradas (sin desbordes; el mensaje del servidor sale en el idioma de la pantalla).
- Sin cambio de estructura de base de datos.

## Decisiones a revisar (Luis no contestó las tres explícitamente; se aplicó lo recomendado)

1. **`{client}` obligatorio** (y no un prefijo fijo con el código). Con códigos de cliente largos el número del paquete crece (máximo 40 caracteres; el peor caso se valida al guardar). Conviene un separador: `PQT-{client}-#####`. Nota: con un consecutivo ancho y códigos que son prefijo uno de otro sin separador (`A` y `A1`) podría coincidir un número muy alto; el salto del contador lo cubre.
2. **Guion en los números tecleados** (`A-1`): cambia el aspecto de las etiquetas de los envíos nuevos con varias piezas por línea; las ya impresas no cambian.
3. **El salto se aplica a todos los documentos** que tienen índice único (no solo al paquete). No lo tienen el despacho manual ni la ruta (sin índice único): ahí no se salta nada.

## Lo que quedó fuera

- **Consulta de formatos repetidos entre clientes** (propuesta 4 del análisis): no se construyó pantalla; para ver hoy qué clientes comparten un formato de paquete sin `{client}` (riesgo de choque), correr en la base (solo lectura):
  `SELECT TenantId, PackageNumberFormat, COUNT(*) AS Clientes FROM dbo.Client WHERE IsActive = 1 AND PackageNumberFormat IS NOT NULL GROUP BY TenantId, PackageNumberFormat HAVING COUNT(*) > 1;`
- La carta de porte (conduce) se queda como está (decisión de Luis: no la entiende y no la pide).
- El importador de envíos (`OrderImportService`) conserva su mensaje propio («El número de pieza {n} ya existe en otro envío.»).
