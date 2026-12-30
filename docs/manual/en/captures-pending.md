# Captures still in Spanish (0 of 616 referenced; 616 are in English)

These images are an exact copy of the Spanish capture because no Playwright walkthrough regenerated them in English: captures of the
warehouse app and the mobile apps (taken on a device), PDFs, and screens whose walkthrough already fails with the current interface
(outdated walkthroughs, tracked in a separate task). Regenerate them with the recipe in [translation-notes.md](translation-notes.md).


## Spanish text that remains inside the English captures (it only exists in Spanish in the software)

Every English capture was taken with the interface in English. A visual review found a few texts that the **server or the app** only has in Spanish; they cannot
be changed from the walkthroughs and need a software change (an English message next to the Spanish one):

- Route and dispatch notices: "El vehículo no tiene documentos registrados.", "N paradas tienen ubicación aproximada o sin coordenadas.", "La ruta no tiene vehículo asignado.", "El estatus actual no permite la acción 'ASSIGN_TRIP'." (fe2a-*, fe2b-*).
- Scan station results: "No se encontró la pieza.", "Asignado a la ruta … (brincó N estatus)", "No hay ruta abierta para la zona …" (fe1-*).
- Piece statuses of claims in the client portal ("Por verificar", "Perdido", "Reclamada") and the scan notice "La pieza … apareció…" (l111-*).
- Suggested bin reasons "Consolidar con el mismo producto", "Reserva vacía" (f6-tarea-completar, l16-recibo-directo-*); "Envío: ORD-… · Factura: FAC-…" on pick batch cards (f6-recolecciones).
- Job results and system notices saved in Spanish ("Ninguna factura nueva por vencer.", "Prueba completada.", bell notices): l50-*, l52-campanita; COD run details (l85-corrida); freight line "Flete STANDARD/BOX" (l119-factura); "Envío ORD-…" and "Ajustado:" in driver settlement (l96-ficha, l96-exportada).
- Invoice-check results "Factura procesada" and "No entregada" and their detail texts (l126-corrida): the English keys are missing in `web-app/src/kernel/i18n/en.json`.
- Trusted-computer names such as "Chrome en Windows" (l100-lista, changed to "on" in the test database only), legal-text placeholders "[RAZÓN SOCIAL DEL OPERADOR]" (l102-legal, translated in the response during the capture only), "Invalid code." / PIN and process errors from the server (f1-mi-cuenta-mfa-activar, f8a-pin-trivial-rechazado, f18-proceso-avanzar-error).
- The label key `warehouse.inventory.filters.zone` appears raw in the movement ledger filters (f6-inventario-saldos, f19-d-kardex, f7a-inventario-*): the key is missing in the app dictionaries.
- Kemi's answers are in Spanish because the help index is built from the Spanish manual (l218-*).


## Added on 2026-12-03 (parity of the English manual, plan F7 piece N1)

The screen chapters L219, L243, L244, L245, L246, L247, L248, L249 and L253 were translated. Their screenshots are in English where the walkthrough
produced an `-en-` variant (L247, L248, L249, L251, L252) and are an exact copy of the Spanish capture for the rest:
**L219 (8 images), L243 (7), L244 (17), L245 (5 of 6) and L246 (15)**. They are listed here so they can be regenerated with the recipe in
[translation-notes.md](translation-notes.md).

Parity of this edition against the Spanish manual is checked by `web-app/scripts/check-manual-parity.mjs` (`npm run check:parity`, part of `npm run check`):
same files, same number of headings, table rows, code blocks, images, `<!-- kemi:portal -->` / `<!-- kemi:staff -->` markers (and their position) and FAQ questions.
The only files that exist just in `en/` are `translation-notes.md` and `captures-pending.md` (declared as exceptions in the script).

## Added on 2026-12-30 (Batch 274, product packs)

The 13 `empaques-almacen-*` screenshots used by [frontend/l274-empaques-del-producto.md](frontend/l274-empaques-del-producto.md), chapter 40 and chapter 71 are an exact copy of the Spanish capture
(e19-conteo-unidades, e20-conteo-cajas, e20-agregar-encontrado, e21-recibo-equivalente, e21-recibo-por-tarima, e21-repartir, e22-aviso-de-salida, e22-despacho, e22-despacho-movil,
e22-cambiar-cantidad, e22-nuevo-aviso, e22-recoleccion and e22-recolectar). Regenerate them in English with the walkthrough `web-app/e2e/empaques-en-almacen.spec.ts`
(`MANUAL_LANG=en MANUAL_IMG_DIR=…/en/frontend/img/`), against a test API without e-mail.

Added with Batch 275 (2026-12-30): the same chapter now also uses 8 more Spanish copies: the 6 `empaques-producto-*` screenshots of the product record and the list
(e15-nuevo-ventana, e16-almacenaje-vacio in desktop and mobile, e17-tres-distintos, e17-confirmar and e18-lista; walkthrough `web-app/e2e/empaques-del-producto.spec.ts`) and the 2
`empaques-almacen-e22-despacho-orden-de-venta*` screenshots of the sales order dispatch. **Update of 2026-12-30 (close of Batch 277):** the 6 `empaques-producto-*` screenshots were
retaken in English (and without the “Sold by pack only” checkbox in the Packaging block); only the 2 `empaques-almacen-e22-despacho-orden-de-venta*` remain as Spanish copies. The `ivu-componente-*` screenshots of
[frontend/l275-exencion-ivu-por-componente.md](frontend/l275-exencion-ivu-por-componente.md) were taken in English; the test data inside them (product, period and client names) is Spanish.

## Added on 2026-12-30 (Batch 276, sale by pack on prices)

The `venta-paquete-precios-*` and `venta-paquete-pedido-*` screenshots used by [frontend/l276-venta-por-paquete-en-los-precios.md](frontend/l276-venta-por-paquete-en-los-precios.md) and by
chapters 06, 47, 48, 53 and 55 were taken in English (`-en-` variants; the test data inside them is Spanish). Three are an exact copy of the Spanish capture, because the walkthrough
`web-app/e2e/venta-por-paquete.spec.ts` produced them only in Spanish: `venta-paquete-pedido-formulario-es-escritorio`, `venta-paquete-pedido-modificar-es-escritorio` (also used by
chapter 18) and `venta-paquete-pedido-oferta-es-escritorio`.

## Added on 2026-12-30 (Batch 277, pack price on the offer)

The `precio-paquete-oferta-*` and `precio-paquete-pedido-*` screenshots are used by [frontend/l277-precio-por-paquete-en-la-oferta.md](frontend/l277-precio-por-paquete-en-la-oferta.md) and by
chapters 18, 19, 20, 47, 48 and 49. Six were taken in English (`-en-` variants; the test data inside them is Spanish): the offer lines, the “Pack price” window (desktop and 360 px),
“Add several products”, step 2 of the guided order and the invoice. Eleven are an exact copy of the Spanish capture, because the walkthroughs `web-app/e2e/precio-por-paquete-oferta.spec.ts`
and `web-app/e2e/precio-por-paquete-pedido.spec.ts` produced them only in Spanish: `precio-paquete-oferta-aviso-es-escritorio`, and of `precio-paquete-pedido-*`: `carrito-es-escritorio`,
`resumen-es-escritorio`, `guiado-es-movil-oscuro`, `formulario-es-escritorio`, `orden-es-escritorio`, `modificar-es-escritorio`, `nota-es-escritorio`, `nota-nueva-es-movil`,
`devolucion-aviso-es-movil` and `quickbooks-es-escritorio`. Regenerate them with `MANUAL_LANG=en`, against a test API without e-mail.
