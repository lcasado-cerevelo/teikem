# Lote 252 — avance (números por cliente, factura del cliente FCL- y carta de porte)

Plan: `docs/plan-numeracion-documentos-compania.md` (Lote C). Decisiones: `docs/lote252-decisiones.md`.

| Pieza | Estado |
|---|---|
| 1. Patrón de la compañía para ORDER/INVOICE (catálogo, por cliente), FCL- por omisión, reinicio por cliente | hecho (el paquete queda fuera del catálogo: decisión 1) |
| 2. Comodines en los formatos propios del cliente ({consignee} y fecha; {client} no) | hecho |
| 3. Carta de porte (WAYBILL) | evaluada: no se puede expresar igual; se deja como está (decisión 3); el reintento por choque sigue (probado con altas simultáneas) |
| 4. Panel de numeración de la ficha + vista previa del siguiente número (endpoint nuevo) | hecho; openapi.json editado a mano (mínimo); falta regenerarlo |
| 5. Pruebas | hechas: build 0/0, suite .NET 7043/7043 con SQL real, npm run check en verde |
| 6. Playwright y capturas | hecho: 2/2, 12 capturas revisadas en docs/frontend/lote252-capturas/ |
| 7. Documento de decisiones | hecho |

Lote cerrado por el implementador (sin commit: lo hace quien coordina).
