# Lote 249 FN — pantallas de modificar una orden de venta, adición, «Por aprobar», reabrir el empaque y unir al envío

## Qué se construyó
- `features/sales/changes/`: `ModifyOrderModal` (asistente de cuatro pasos: Líneas, Términos, Autorización, Vista previa), `ChangeLinesEditor`, `ChangeAuthorizationStep`, `ChangePreview`, `ChangeHistoryPanel`, `ChangeDetailModal`, `ChangeDecisionActions` (aprobar y aplicar, rechazar con nota, retirar), `AdditionModal`, `PendingApprovalBanner`, `PendingApprovalsTab`, `changesApi.ts`, `changeRules.ts` y `changes.css` (clases con prefijo `soc-`).
- Órdenes de venta: botones «Modificar orden» y «Orden interna de adición» en la ficha (`OrderModal`), etiquetas «Adición» y «Modificación pendiente» (`OrderBadges`), pestaña «Por aprobar» (`SalesOrdersScreen`, `?tab=approvals`, visible con `sales.modify.approve`); `salesApi.ts` ya no llama la ruta vieja de líneas.
- Pedido guiado: quien tiene `sales.price` escribe el precio de cualquier línea (`ProductsStep`, `wizardRules`).
- Almacén: `ReopenPackDialog` y `JoinOrderShipmentDialog` en la ficha de la recolección y de la maestra.
- Ajustes › Operación › «Modificaciones de órdenes» (`SettingsSalesSection`) y ficha del cliente › Perfil (`ClientSalesChangeSettings`).
- Facturación: `BillingScreen` ofrece la base `ON_REQUEST` «Cuando el usuario decida (orden aprobada)», con su ayuda en es y en (`billing.settings.onRequest` y `triggerHelp`).
- Contrato regenerado (`web-app/openapi.json`, `schema.d.ts` de `web-app` y `app-cliente`). `app-almacen` y `app-movil` no cambian.

## Decisiones
- El texto del servidor en español (bloqueos, motivos de recolecciones, regla de aprobación) se traduce en la web desde datos o por reconocimiento del mensaje conocido (`serverText` en `changeRules.ts`); un mensaje desconocido se muestra como lo manda el servidor. La razón del IVU (por ejemplo `TAXABLE`) y los números de factura salen como código en la diferencia.
- La fecha de autorización por defecto es «ahora + 59 s» redondeada al minuto, para no quedar antes de la orden recién creada (el servidor rechaza una fecha anterior a la orden).
- «Unir al envío» calcula la familia (orden, original y adiciones) con las recolecciones de `GET sales-orders/{id}`; no hay endpoint de candidatos.
- «Mínimo: 0» aparece en una línea solo recolectada porque la reversa mínima permite bajar (se deshace la recolección). Quitar la línea entera es la acción «Quitar línea».
- Los ajustes de la compañía usan un segundo panel dentro de `SettingsSalesSection`, sin tocar `OperationsTab`.
- La bandeja «Por aprobar» pagina con `skip`/`take` (tope 200) y lleva `exportRows`.
- El menú no cambia (`navigation.test.ts` sin cambios): la bandeja es una pestaña de Órdenes de venta.
- Se corrigieron en el recorrido: una fila del historial de 60 px, un interruptor que desbordaba a 390 px y la fecha de autorización por defecto anterior a la orden.

## Arreglos posteriores al commit (sin commitear)
- `OrderModal`: el panel «Facturas y QuickBooks» se muestra también si la orden se puede modificar (`canModify`), no solo si ya salió algo o tiene adiciones. Antes, una orden solo pedida y ya facturada con `ON_REQUEST` no mostraba su factura.
- `changes.css`: se quitó un hueco de unos 30 px entre la nota y los botones de la decisión (`.soc-form > .f` y su `.help` sin margen propio; 4 px arriba de la ayuda).
- `BillingScreen`: la opción `ON_REQUEST` con su texto de ayuda es/en (la opción ya iba en el commit del lote; el documento anterior decía que no).
- Recorrido nuevo `e2e/lote249-aprobar-facturada.spec.ts` (API de pruebas **sin correo**, `Auth__Onboarding__Enabled=false`): crea un usuario con el rol «Supervisor de ventas» (trae `sales.modify.approve`), distinto de quien registra, y una orden facturada con la base `ON_REQUEST` (corrida generada, revisada y aprobada); al terminar devuelve la base de facturación a la que tenía.

## Cómo se probó
- Pruebas de componente: `changeRules.test.ts`, `ModifyOrderModal.test.tsx`, `ChangeHistoryPanel.test.tsx`, `PendingApprovalsTab.test.tsx`, `ReopenPackDialog.test.tsx`, `wizardRules.test.ts` y las de lo tocado (`SalesOrdersScreen.test.tsx`).
- `npm run check` en `web-app`: verde (exit 0).
- `e2e/lote249-modificar-orden.spec.ts` contra un API de pruebas **sin correo**: pasó en 4 aspectos (1440 px es/claro y en/oscuro; 390 px es/oscuro y en/claro). Las capturas `docs/manual/frontend/img/l249-*.png` se regeneraron y se revisaron una por una: filas de la tabla ≤ 56 px, sin scroll horizontal, sin desbordes.
- Después se agregó `e2e/lote249-aprobar-facturada.spec.ts`, que captura lo que faltaba: el botón «Aprobar y aplicar» visto por otra persona con `sales.modify.approve` (`l249-aprobar-pendiente-*`, `l249-aprobar-detalle-*` y `l249-aprobar-aplicada-*`, después de aprobar) y una orden ya facturada con `ON_REQUEST` (`l249-facturada-ficha-*` y `l249-facturada-modificar-*`, con el aviso «solo se le puede añadir» y el número de la factura). Las comprobaciones del spec: el aviso y el botón no se desbordan, el botón cabe en la pantalla y no hay scroll horizontal de página, en los cuatro aspectos (1440 px es/claro y en/oscuro; 390 px es/oscuro y en/claro). Son 20 archivos nuevos en `docs/manual/frontend/img/`; quien escribe este documento abrió dos (`l249-aprobar-pendiente-escritorio-es-light.png` y `l249-facturada-modificar-escritorio-es-light.png`) y se ven completas, sin desbordes. No volvió a correr el spec ni abrió las otras 18.
- Sigue sin prueba de componente `ProductsStep`, `PendingApprovalBanner` ni `JoinOrderShipmentDialog` (las cubre el recorrido).
