# Lote 274 — Empaques del producto: recibo, almacenaje y despacho

Fecha: 2026-12-30. Pedido de Luis. Es la **Parte 1** de `docs/empaques-y-venta-por-paquete-diseno.md` (secciones 3, 8.1 y 9.1). Las partes 2 (venta por paquete en los precios), 3 (precio por paquete en la oferta) y 4 (exención temporal del IVU) **no** son de este lote. Se trabajó en `master`, en tres entregas: servidor (`bce4aaf`), aparato de almacén (`f7c4336`) y web (`a99030d`).

## 1. Qué se construyó

**El producto tiene tres empaques**, opcionales e independientes: **Recibo**, **Almacenaje** y **Despacho**. Cada uno es una unidad de empaque más cuántas unidades base trae; vacío significa «Por unidad». El inventario, lo que se guarda y lo que viaja al API siguen **siempre en unidad base**: el empaque solo ayuda a capturar y a leer el equivalente.

**Base de datos** (sección «2026-12-30 — Empaques del producto» al final de `Diseño/logistica-db-update.sql`; solo agrega, idempotente):
- `dbo.Product.PackUomLookupId` / `PackQty` se quedan y pasan a ser el empaque de **recibo**.
- Columnas nuevas `StoragePackUomLookupId` / `StoragePackQty` y `DispatchPackUomLookupId` / `DispatchPackQty`, con `CK_Product_StoragePack` y `CK_Product_DispatchPack` («ambos o ninguno», cantidad mayor que 0).
- El empaque que ya tenía cada producto se copia a los dos pares nuevos **solo al crear las columnas**: volver a correr el script no pisa lo que alguien haya vaciado o cambiado.
- Sin permisos nuevos: se edita con el producto (`inventory.manage`).

**Servidor:**
- `ProductRules`: validación de los tres renglones con el campo y el mensaje de **ese** renglón, y la regla «si solo llega `packUom` / `packQty` (o `clearPack`), vale para los tres». Diez mensajes nuevos (cinco de almacenaje y cinco de despacho) con su inglés en `Localization/en/empaques-del-producto.json`.
- API de productos: `storagePackUom`, `storagePackQty`, `clearStoragePack`, `dispatchPackUom`, `dispatchPackQty` y `clearDispatchPack` en el alta y la edición; los tres pares (código, nombre y cantidad) en la lista y la ficha. `openapi.json` y los tipos de la web, el aparato y el portal regenerados.
- Importación y exportación de productos con los cuatro campos nuevos; la plantilla que no trae ninguno sigue poniendo el mismo empaque en los tres.
- Vistas e indicadores (`ProductDataSource`): `StoragePackUom`, `StoragePackQty`, `DispatchPackUom` y `DispatchPackQty`.
- Sincronización del aparato: los tres empaques; los campos de siempre siguen siendo el de recibo.
- El **shopper** de la oferta toma la presentación del empaque de **despacho**. El catálogo del pedido da las unidades de la regla de venta si el producto «se vende solo por paquete» y, si no, las del empaque de despacho como ayuda.
- Se agregaron las librerías nativas de SkiaSharp y HarfBuzz para Linux (ver decisión i).

**Web:**
- Ficha del producto: bloque propio **Empaque**, entre Inventario y Precios, con la casilla **«Mismo empaque para recibo, almacenaje y despacho»** (marcada por omisión; no se guarda) y los renglones **Recibo**, **Almacenaje** y **Despacho**; un renglón vacío dice «Por unidad». «Se vende solo por paquete» queda al final del bloque, referida al empaque de recibo.
- Lista de productos: la columna **Empaque** y el equivalente del *Disponible* usan el empaque de almacenaje.
- **Conteo cíclico** con el de almacenaje (calculadora y «Agregar lo encontrado»); **recibo** (línea y Repartir) con el de recibo; **recolección**, **aviso de salida** (nuevo, ficha, cambiar la cantidad y despachar) y **despacho de la orden de venta** con el de despacho. Botón **Por empaque** y equivalente («= 3 × Paquete de 6 + 2 sueltas») iguales en todas.
- De paso: a 480 px o menos las tablas de despacho se apilan (se salían a 360 px) y se corrigieron casillas blancas en el tema oscuro.

**Aparato de almacén (`app-almacen`):**
- Base local v25: seis columnas nuevas; los productos ya descargados arrancan con el empaque de recibo en los tres, y se borra la marca de sincronización de productos para que la primera sincronización los baje completos una vez.
- **Recibir** usa el empaque de recibo; **Conteo**, **Transferir** y **Ajustar**, el de almacenaje; el **despacho** (manual, de orden de venta y de aviso de salida) muestra el equivalente en el empaque de despacho bajo la cantidad.

## 2. Cómo se probó

| Qué | Resultado |
|---|---|
| Pruebas del servidor (`dotnet test`) | **8 516 pasan y 8 fallan**. Las 8 ya fallaban **antes** del lote y no se tocaron: 4 de `OfferFlyerPdfTests`, 3 de `SalesOrderPdfTests` y 1 de `Lote263DispatchZonesSqlTests` |
| Casos E1 a E14 del diseño | En `ProductPackagingTests` (reglas y servicio), `ProductPackagingSqlTests` (base: copia única, script dos veces, importación y exportación de ida y vuelta) y `ProductImportTests` (plantilla vieja y nueva) |
| Web: `npm run check` | Completo en verde (tipos generados, tsc, lint, pruebas y build) |
| Web: recorrido `web-app/e2e/empaques-del-producto.spec.ts` (E15 a E18) | 6 de 6. Capturas miradas (español e inglés, claro y oscuro, escritorio y 360 px) |
| Web: recorrido `web-app/e2e/empaques-en-almacen.spec.ts` (E19 a E22) | **10 de 10** contra el API real de pruebas, incluido el despacho de la orden de venta. En la primera corrida ese caso se saltó (8 pasan y 2 saltadas) y solo se había visto con respuestas simuladas; se corrió después, con el Lote 275, al darle precio de venta a los productos del recorrido. Capturas miradas |
| Aparato: tipos, lint y pruebas | En verde; 908 pruebas. Base local v25 con descarga completa de productos |
| Aparato real o emulador (caso E23) | **No probado.** Queda pendiente del dueño con el APK |

Los recorridos se corrieron contra un API de pruebas sin correo. Las capturas de almacén quedaron en `docs/manual/frontend/img/empaques-almacen-*.png`; las de la ficha del producto y la lista, en `docs/manual/frontend/img/empaques-producto-*.png` (6 archivos, agregados con el Lote 275).

## 3. Decisiones a revisar por Luis

a. **El shopper lee el empaque de despacho**, mientras la regla «Se vende solo por paquete» sigue con el de recibo hasta la parte 2. Un producto con empaques distintos puede anunciarse en el shopper con una presentación y venderse en múltiplos de otra.
b. **En el aparato el despacho solo muestra el equivalente**; no captura por paquetes. La cantidad se escribe en unidades.
c. **No muestran empaque**: las devoluciones de venta y Acomodar del aparato, y las transferencias y los ajustes de la web.
d. **La ayuda de empaque de la web lee el producto y exige `inventory.view`.** Quien recibe o despacha sin ese permiso no ve «Por empaque» ni el equivalente y captura solo en unidades.
e. **El documento de despacho impreso (PDF) todavía no muestra el equivalente en empaque.** Queda pendiente.
f. **Volver a marcar la casilla con renglones distintos pide confirmar** y deja los tres con el empaque de recibo (era PROPUESTA en el caso E17 del diseño).
g. **Los APK anteriores siguen ofreciendo el empaque de recibo en el conteo** (y en Transferir y Ajustar), porque solo conocen ese. Se corrige al instalar la versión nueva.
h. **La unidad `PALLET` se llama «Tarima» en español** (así está en la lista *Unidad de medida*); el diseño decía «Paleta». Se cambia en Catálogos si se prefiere otro nombre.
i. **Se agregaron al proyecto las librerías de SkiaSharp para Linux** (`SkiaSharp.NativeAssets.Linux.NoDependencies` y `HarfBuzzSharp.NativeAssets.Linux`), porque las pruebas de PDF abortaban la corrida completa en el CI. En Windows no cambia nada.

## 4. Qué quedó fuera

- Las partes 2, 3 y 4 del diseño (venta por paquete en los precios, precio por paquete en la oferta y exención temporal del IVU).
- La prueba en un aparato real o emulador (E23).
- El equivalente en empaque en el PDF del documento de despacho, y el empaque en las pantallas de la decisión (c).
- Capturar por paquetes en el despacho del aparato.
- Las 8 pruebas del servidor que ya fallaban (PDF de la oferta, PDF de la orden de venta y una de zonas de despacho): no son de este lote.
- Capturas en inglés de las pantallas de almacén y de la ficha del producto (anotadas en `docs/manual/en/captures-pending.md`). Las capturas en español de la ficha, la lista y el despacho de la orden de venta ya están en el capítulo de pantallas.

## 5. Documentación

- Manual: [06 — Empaque del producto](manual/06-inventario-y-almacen.md#empaque-del-producto-2026-10-09) (los tres empaques, la casilla, los casos, cuál usa cada pantalla, API, importación, validaciones y compatibilidad), [09 — Empaques del producto en el aparato](manual/09-app-almacen.md#empaques-del-producto-en-el-aparato-lote-274-2026-12-30), [40 — Avisos de salida](manual/40-avisos-de-salida.md), [71 §10.5](manual/71-recibo-lotes-y-reparto.md) y notas en los capítulos 73, 74 y 81.
- Pantallas: [L274](manual/frontend/l274-empaques-del-producto.md).
- FAQ: sección «Lote 274 — Empaques del producto: recibo, almacenaje y despacho» en `docs/manual/faq.md`.
- Todo con su versión en `docs/manual/en` y los índices de Kemi regenerados.
