# Auditoría de los campos de fecha y hora (2026-12-15)

Regla del dueño — FECHAS (2026-12-11, en `CLAUDE.md`): todo campo de fecha (y de hora) de cualquier pantalla lleva **calendario** además de poder
escribirse; el calendario es un **ícono** dentro o junto al campo (nunca un botón con la palabra «Calendario») y **tocar el campo vacío lo abre**.
La hora lleva su selector de hora. Esta auditoría recorre `web-app`, `app-movil`, `app-almacen` y `app-cliente` (portal del cliente en teléfono y
en la web). Las páginas públicas (`web/`) no tienen campos de fecha.

## Resumen

| App | Campos de fecha/hora | Ya cumplían | Arreglados | Excepciones |
|---|---|---|---|---|
| `web-app` | 157 usos (59 DateField, 54 DateInput, 22 DateRangeFilter, 6 DateTimeField, 5 DateTimeInput, 11 hora) | 127 fechas del kit + 4 internos del kit + 1 hora que siempre trae valor | 4 fechas que eran `<input type="date">` del navegador; 11 fecha y hora (reloj con selector en DateTimeField/DateTimeInput); 10 horas `TextInput type="time"` (ya tenían el reloj del navegador; ahora tocarlas vacías lo abre) | ninguna |
| `app-movil` | 1 («Fecha requerida» de «Nuevo pedido») | 1 | 0 (solo la versión web de prueba abre ahora el calendario al tocarla vacía) | `DateField` en la web: es el `<input type="date">` del navegador (solo para el recorrido visual) |
| `app-almacen` | 3 (fecha de recepción y 2 vencimientos de lote) | 1 (fecha de recepción: lista de días, no texto) | 2 (vencimiento al recibir y en «Otra posición» del conteo) | ninguna |
| `app-cliente` | 19 usos (5 DateInput, 8 DateRangeFilter, 4 campos de texto en avisos de almacén, 2 internos del kit) | 0 en el teléfono (el `DateInput` del teléfono era texto «AAAA-MM-DD» sin calendario); todos en la web | todos: `DateInput` del teléfono con calendario + los 4 campos de texto de «Aviso de llegada/salida» pasados a `DateInput` | `DateInput.tsx` (ejemplo «AAAA-MM-DD» del propio kit) y `DateInput.web.tsx` (`<input type="date">` del navegador) |

**Dependencias nativas: ninguna nueva.** `app-movil` ya traía `@react-native-community/datetimepicker` 9.1.0 (APK de «Fecha requerida»). En
`app-almacen` y `app-cliente` el calendario se dibujó con vistas de React Native (`CalendarModal`), así que **no exige APK nuevo por una
dependencia**; el código nuevo sí llega a los aparatos con la próxima compilación o actualización de cada app.

## Cómo quedó cada app

- **web-app**: toda fecha usa el kit (`DateField`/`DateInput`, `DateRangeFilter`, `DateTimeField`/`DateTimeInput`): ícono de calendario dentro del
  campo, se abre al entrar o tocar el campo, se escribe con el formato de la compañía. Lo nuevo: los 4 `<input type="date">` de Análisis de ventas
  pasan al `DateField`; la hora de `DateTimeField` trae un ícono de reloj que abre el selector de hora del navegador (y tocar la hora vacía también);
  `TextInput type="time"` abre su selector al tocarlo vacío (`kernel/ui/nativePicker.ts`).
- **app-movil**: `components/DateField.tsx` (calendario nativo con ícono; tocar vacío lo abre). Único uso: `components/sales/DeliveryStep.tsx:103`.
- **app-almacen**: se deja el teclado (lector y teclado físico del Zebra) y al lado va el botón con el ícono del calendario (`kernel/ui/CalendarModal.tsx`:
  `CalendarButton` + `CalendarModal`, pantalla completa con días de 52 dp); tocar el campo vacío también lo abre. El día escogido se escribe con el
  formato de la compañía (MM/DD/AAAA con Puerto Rico).
- **app-cliente**: `kernel/ui/DateInput.tsx` (teléfono) lleva el ícono de calendario dentro del campo y abre `CalendarModal` al tocarlo o al tocar el
  campo vacío; al escribir, los guiones se ponen solos. En la web (`DateInput.web.tsx`) sigue el `<input type="date">` del navegador y ahora tocarlo
  vacío abre su calendario (`showPicker`).

## Pruebas que vigilan la regla (con su lista de excepciones)

| App | Prueba | Qué vigila |
|---|---|---|
| `web-app` | `src/kernel/ui/dateFields.test.ts` (vitest) | escáner con el analizador de TypeScript: ningún `<input>`/`TextInput` de tipo date/datetime-local/month/week, ningún `placeholder` con forma de fecha, ningún `<input>` de texto llamado «…Date/fecha»; el kit conserva el ícono y la apertura al tocar |
| `app-movil` | `scripts/test-datefield.mjs` (`npm run test:datefield`) | mismas reglas sobre los `.tsx` (claves `…DATE…/FECHA/EXPIR` en un TextInput/FormInput/Field) y que `DateField` conserve el ícono, la apertura al tocar vacío y `showPicker` en la web |
| `app-almacen` | `src/kernel/ui/dateFields.test.tsx` (jest) | un campo con `datePlaceholder()` o etiqueta `…expiry/…date` debe abrir el calendario (`onPressIn` u `onCalendar`) y el archivo pinta `CalendarButton`; reglas del calendario; botón con ícono sin la palabra «Calendario». Además `__routeTests__/countOtherBinScreen.test.tsx` toca el campo vacío y el ícono |
| `app-cliente` | `src/kernel/ui/dateFields.test.ts` y `DateInput.test.tsx` (jest) | escáner (placeholders, `Field`/`TextInput` con clave de fecha, `<input type="date">` fuera del kit) y el comportamiento: ícono, tocar vacío, mes de la fecha, mínimo, «Quitar fecha» |

## Inventario: app-movil

| Archivo:línea | Pantalla | Campo | Estado |
|---|---|---|---|
| `app-movil/src/components/sales/DeliveryStep.tsx:103` | Nuevo pedido → Entrega | Fecha requerida (`DateField`) | ya tenía calendario (2026-12-11) |
| `app-movil/src/components/DateField.tsx:57` | (kit) versión web | `<input type="date">` | excepción declarada: solo el recorrido visual en el navegador; tocar vacío abre el calendario |

## Inventario: app-almacen

| Archivo:línea | Pantalla | Campo | Estado |
|---|---|---|---|
| `app-almacen/src/app/receive.tsx:568` | Recibir → inicio del recibo | Fecha de recepción (`ReceiptDatePicker`) | ya cumplía: no es texto, es una lista de días (Hoy, Ayer…) que abre al tocar la fila |
| `app-almacen/src/app/receive.tsx:897` | Recibir → producto por lote | Vencimiento | **arreglado**: teclado + botón con ícono de calendario; tocar vacío lo abre |
| `app-almacen/src/features/count/OtherBinForm.tsx:187` | Conteo por producto → Otra posición | Vencimiento del lote (opcional) | **arreglado**: igual |

## Inventario: app-cliente

| Archivo:línea | Pantalla | Campo | Estado |
|---|---|---|---|
| `app-cliente/src/kernel/ui/DateInput.tsx` | (kit, teléfono) | todas las fechas del portal en el teléfono | **arreglado**: ícono de calendario + `CalendarModal`; tocar vacío lo abre |
| `app-cliente/src/kernel/ui/DateInput.web.tsx` | (kit, web) | todas las fechas del portal en la computadora | ya tenía calendario (navegador); **mejorado**: tocar vacío lo abre |
| `app-cliente/src/features/orders/NewOrderDetailed.tsx:187` | Nuevo envío (detallado) | Fecha lista | arreglado con el kit |
| `app-cliente/src/features/orders/NewOrderDetailed.tsx:190` | Nuevo envío (detallado) | Fecha límite | arreglado con el kit |
| `app-cliente/src/features/orders/NewOrderQuick.tsx:211` | Nuevo envío (rápido) | Fecha de la fila | arreglado con el kit |
| `app-cliente/src/features/orders/NewOrderQuick.tsx:244` | Nuevo envío (rápido) → guardados | Desde | arreglado con el kit |
| `app-cliente/src/features/orders/NewOrderQuick.tsx:250` | Nuevo envío (rápido) → guardados | Hasta | arreglado con el kit |
| `app-cliente/src/kernel/ui/DateRangeFilter.tsx:46` / `:50` | (kit) filtro de fechas «Personalizado» | Desde / Hasta | arreglado con el kit |
| `app-cliente/src/features/orders/OrdersScreen.tsx:96` / `:117` | Envíos | filtro de fechas | arreglado con el kit |
| `app-cliente/src/features/salesOrders/SalesOrdersScreen.tsx:105` / `:121` | Órdenes de venta | filtro de fechas | arreglado con el kit |
| `app-cliente/src/features/warehouse/WarehouseScreen.tsx:233` / `:244` | Almacén → Movimientos | filtro de fechas | arreglado con el kit |
| `app-cliente/src/features/warehouse/WarehouseScreen.tsx:304` | Almacén → Avisos de llegada | Llegada esperada (filtro) | arreglado con el kit |
| `app-cliente/src/features/warehouse/WarehouseScreen.tsx:367` | Almacén → Avisos de salida | Fecha requerida (filtro) | arreglado con el kit |
| `app-cliente/src/features/warehouse/CreateForms.tsx:185` | Nuevo aviso de llegada → línea con lote | Vencimiento del lote | **arreglado**: era texto «2027-03-01» → `DateInput` |
| `app-cliente/src/features/warehouse/CreateForms.tsx:268` | Nuevo / editar aviso de llegada | Llegada esperada | **arreglado**: era texto «2026-12-31» → `DateInput` |
| `app-cliente/src/features/warehouse/CreateForms.tsx:311` | Nuevo aviso de salida | Fecha requerida | **arreglado**: era texto → `DateInput` |
| `app-cliente/src/features/warehouse/CreateForms.tsx:360` | Editar aviso de salida | Fecha requerida | **arreglado**: era texto → `DateInput` |

## Inventario: web-app

Los usos dentro de `kernel/ui/` son el propio kit. «Ya tenía calendario» = `DateField` del kit (ícono, abre al entrar o tocar, formato de la compañía).

| Archivo:línea | Pantalla (carpeta/archivo) | Control | Estado |
|---|---|---|---|
| `web-app/src/features/accounting/AccountingScreen.tsx:219` | accounting/AccountingScreen | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/accounting/AccountingScreen.tsx:223` | accounting/AccountingScreen | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/analytics/ChartsPage.tsx:249` | analytics/ChartsPage | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/analytics/ChartsPage.tsx:256` | analytics/ChartsPage | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/analytics/DefinitionEditor.tsx:300` | analytics/DefinitionEditor | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/analytics/DefinitionEditor.tsx:303` | analytics/DefinitionEditor | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/analytics/DefinitionRangeModal.tsx:92` | analytics/DefinitionRangeModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/analytics/DefinitionRangeModal.tsx:95` | analytics/DefinitionRangeModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/analytics/RangeModal.tsx:91` | analytics/RangeModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/analytics/RangeModal.tsx:94` | analytics/RangeModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/analytics/ReportResultScreen.tsx:139` | analytics/ReportResultScreen | filtro Desde/Hasta (DateRangeFilter → DateField) | ya tenía calendario |
| `web-app/src/features/analytics/ReportScheduleParts.tsx:121` | analytics/ReportScheduleParts | hora (`<input type="time">` del navegador) | ya tenía selector (reloj del navegador); siempre trae valor |
| `web-app/src/features/billing/BillingScreen.tsx:131` | billing/BillingScreen | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/billing/BillingScreen.tsx:135` | billing/BillingScreen | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/billing/CollectionsParts.tsx:131` | billing/CollectionsParts | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/billing/CollectionsParts.tsx:282` | billing/CollectionsParts | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/billing/CollectionsParts.tsx:286` | billing/CollectionsParts | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/billing/ConsignmentTab.tsx:393` | billing/ConsignmentTab | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/clients/ClientCreateModal.tsx:123` | clients/ClientCreateModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/clients/ClientDocumentsPanel.tsx:85` | clients/ClientDocumentsPanel | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/clients/ClientDocumentsPanel.tsx:89` | clients/ClientDocumentsPanel | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/clients/ClientDocumentsPanel.tsx:255` | clients/ClientDocumentsPanel | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/clients/ClientDocumentsPanel.tsx:259` | clients/ClientDocumentsPanel | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/clients/ContractCreateModal.tsx:64` | clients/ContractCreateModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/clients/ContractCreateModal.tsx:67` | clients/ContractCreateModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/clients/ContractQuoteTab.tsx:145` | clients/ContractQuoteTab | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/clients/ContractRatesTab.tsx:109` | clients/ContractRatesTab | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/clients/ContractRatesTab.tsx:171` | clients/ContractRatesTab | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/clients/ContractSpecialTab.tsx:85` | clients/ContractSpecialTab | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/clients/ContractTab.tsx:80` | clients/ContractTab | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/clients/ContractTab.tsx:83` | clients/ContractTab | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/cod/RemittanceParts.tsx:247` | cod/RemittanceParts | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/cod/RemittanceParts.tsx:251` | cod/RemittanceParts | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/consignees/ConsigneeFormModal.tsx:210` | consignees/ConsigneeFormModal | hora (`<input type="time">` del navegador) | ya tenía selector (reloj del navegador); **mejorado**: tocar el campo vacío lo abre |
| `web-app/src/features/consignees/ConsigneeFormModal.tsx:213` | consignees/ConsigneeFormModal | hora (`<input type="time">` del navegador) | ya tenía selector (reloj del navegador); **mejorado**: tocar el campo vacío lo abre |
| `web-app/src/features/customfields/CustomFieldDefinitionModal.tsx:72` | customfields/CustomFieldDefinitionModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/customfields/CustomFieldDefinitionModal.tsx:78` | customfields/CustomFieldDefinitionModal | fecha y hora en formulario (DateTimeInput → DateTimeField) | ya tenía calendario; **hora arreglada** (ícono de reloj con selector; tocar la hora vacía lo abre) |
| `web-app/src/features/dispatch/DispatchScreen.tsx:173` | dispatch/DispatchScreen | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/dispatch/PlanDayModal.tsx:104` | dispatch/PlanDayModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/dispatch/ReassignZoneModal.tsx:96` | dispatch/ReassignZoneModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/dispatch/TripCreateModal.tsx:62` | dispatch/TripCreateModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/dispatch/TripCreateModal.tsx:65` | dispatch/TripCreateModal | hora (`<input type="time">` del navegador) | ya tenía selector (reloj del navegador); **mejorado**: tocar el campo vacío lo abre |
| `web-app/src/features/driverpay/AttemptParts.tsx:117` | driverpay/AttemptParts | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/driverpay/AttemptParts.tsx:118` | driverpay/AttemptParts | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/driverpay/SettlementParts.tsx:251` | driverpay/SettlementParts | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/driverpay/SettlementParts.tsx:255` | driverpay/SettlementParts | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/drivers/DriverCreateModal.tsx:69` | drivers/DriverCreateModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/drivers/DriverDocumentsPanel.tsx:85` | drivers/DriverDocumentsPanel | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/drivers/DriverDocumentsPanel.tsx:88` | drivers/DriverDocumentsPanel | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/drivers/DriverProfilePanel.tsx:128` | drivers/DriverProfilePanel | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/drivers/DriverRatesPanels.tsx:71` | drivers/DriverRatesPanels | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/drivers/DriverTripsPanel.tsx:47` | drivers/DriverTripsPanel | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/drivers/DriverTripsPanel.tsx:124` | drivers/DriverTripsPanel | filtro Desde/Hasta (DateRangeFilter → DateField) | ya tenía calendario |
| `web-app/src/features/fleet/AvailabilityTab.tsx:109` | fleet/AvailabilityTab | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/fleet/DispatchZonesTab.tsx:264` | fleet/DispatchZonesTab | hora (`<input type="time">` del navegador) | ya tenía selector (reloj del navegador); **mejorado**: tocar el campo vacío lo abre |
| `web-app/src/features/fleet/FuelLogModal.tsx:56` | fleet/FuelLogModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/fleet/FuelLogModal.tsx:59` | fleet/FuelLogModal | hora (`<input type="time">` del navegador) | ya tenía selector (reloj del navegador); **mejorado**: tocar el campo vacío lo abre |
| `web-app/src/features/fleet/FuelTab.tsx:144` | fleet/FuelTab | filtro Desde/Hasta (DateRangeFilter → DateField) | ya tenía calendario |
| `web-app/src/features/fleet/ScheduleModal.tsx:106` | fleet/ScheduleModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/fleet/VehicleDocumentsPanel.tsx:54` | fleet/VehicleDocumentsPanel | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/fleet/VehicleDocumentsPanel.tsx:57` | fleet/VehicleDocumentsPanel | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/fleet/WorkOrderCreateModal.tsx:80` | fleet/WorkOrderCreateModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/fleet/WorkOrderDetailPanel.tsx:149` | fleet/WorkOrderDetailPanel | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/fleet/WorkOrderDialogs.tsx:90` | fleet/WorkOrderDialogs | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/fleet/WorkOrdersTab.tsx:152` | fleet/WorkOrdersTab | filtro Desde/Hasta (DateRangeFilter → DateField) | ya tenía calendario |
| `web-app/src/features/integrations/EmailSection.tsx:75` | integrations/EmailSection | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/monitor/MonitorScreen.tsx:122` | monitor/MonitorScreen | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/orders/OrderActionDialogs.tsx:340` | orders/OrderActionDialogs | fecha y hora (DateTimeField) | ya tenía calendario; **hora arreglada** (ícono de reloj con selector; tocar la hora vacía lo abre) |
| `web-app/src/features/orders/OrderDetailPanel.tsx:258` | orders/OrderDetailPanel | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/orders/OrderDetailPanel.tsx:261` | orders/OrderDetailPanel | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/orders/OrderEntryForm.tsx:277` | orders/OrderEntryForm | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/orders/OrderEntryForm.tsx:280` | orders/OrderEntryForm | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/orders/OrderListScreen.tsx:391` | orders/OrderListScreen | filtro Desde/Hasta (DateRangeFilter → DateField) | ya tenía calendario |
| `web-app/src/features/orders/OrderListScreen.tsx:406` | orders/OrderListScreen | filtro Desde/Hasta (DateRangeFilter → DateField) | ya tenía calendario |
| `web-app/src/features/orders/OrderQuickEntry.tsx:316` | orders/OrderQuickEntry | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/orders/OrderQuickEntry.tsx:485` | orders/OrderQuickEntry | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/orders/OrderQuickEntry.tsx:489` | orders/OrderQuickEntry | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/rentals/RentalDialogs.tsx:167` | rentals/RentalDialogs | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/rentals/RentalFormModal.tsx:284` | rentals/RentalFormModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/rentals/RentalFormModal.tsx:287` | rentals/RentalFormModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/rentals/RentalFormModal.tsx:295` | rentals/RentalFormModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/rentals/RentalReturnListScreen.tsx:146` | rentals/RentalReturnListScreen | filtro Desde/Hasta (DateRangeFilter → DateField) | ya tenía calendario |
| `web-app/src/features/rentals/RentalReturnModal.tsx:140` | rentals/RentalReturnModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/sales/OrderModal.tsx:453` | sales/OrderModal | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/sales/QuickBooksTab.tsx:547` | sales/QuickBooksTab | filtro Desde/Hasta (DateRangeFilter → DateField) | ya tenía calendario |
| `web-app/src/features/sales/SalesOrdersScreen.tsx:215` | sales/SalesOrdersScreen | filtro Desde/Hasta (DateRangeFilter → DateField) | ya tenía calendario |
| `web-app/src/features/sales/authorizations/PromiseFields.tsx:36` | sales/authorizations/PromiseFields | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/sales/changes/ChangeAuthorizationStep.tsx:81` | sales/changes/ChangeAuthorizationStep | fecha y hora (DateTimeField) | ya tenía calendario; **hora arreglada** (ícono de reloj con selector; tocar la hora vacía lo abre) |
| `web-app/src/features/sales/wizard/DeliveryStep.tsx:117` | sales/wizard/DeliveryStep | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/salesAnalysis/FieldRouteTab.tsx:133` | salesAnalysis/FieldRouteTab | filtro Desde/Hasta (DateRangeFilter → DateField) | ya tenía calendario |
| `web-app/src/features/salesAnalysis/ImportHistory.tsx:98` | salesAnalysis/ImportHistory | fecha (DateField del kit) | **arreglado** (era `<input type="date">` del navegador → DateField) |
| `web-app/src/features/salesAnalysis/ReceivablesImport.tsx:145` | salesAnalysis/ReceivablesImport | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/salesAnalysis/RoutePeoplePanel.tsx:199` | salesAnalysis/RoutePeoplePanel | fecha (DateField del kit) | **arreglado** (era `<input type="date">` del navegador → DateField) |
| `web-app/src/features/salesAnalysis/RoutePeoplePanel.tsx:247` | salesAnalysis/RoutePeoplePanel | fecha (DateField del kit) | **arreglado** (era `<input type="date">` del navegador → DateField) |
| `web-app/src/features/salesAnalysis/SetupTab.tsx:726` | salesAnalysis/SetupTab | fecha (DateField del kit) | **arreglado** (era `<input type="date">` del navegador → DateField) |
| `web-app/src/features/scan/ScanScreen.tsx:378` | scan/ScanScreen | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/specialPrices/SpecialPricesPanel.tsx:308` | specialPrices/SpecialPricesPanel | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/specialPrices/SpecialPricesPanel.tsx:312` | specialPrices/SpecialPricesPanel | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/specialPrices/SpecialPricesPanel.tsx:381` | specialPrices/SpecialPricesPanel | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/specialPrices/SpecialPricesPanel.tsx:385` | specialPrices/SpecialPricesPanel | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/system/JobsScreen.tsx:71` | system/JobsScreen | hora (`<input type="time">` del navegador) | ya tenía selector (reloj del navegador); **mejorado**: tocar el campo vacío lo abre |
| `web-app/src/features/system/audit/ActivityTab.tsx:175` | system/audit/ActivityTab | filtro Desde/Hasta (DateRangeFilter → DateField) | ya tenía calendario |
| `web-app/src/features/system/audit/TrustedNetworkModal.tsx:238` | system/audit/TrustedNetworkModal | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/system/settings/CalendarTab.tsx:142` | system/settings/CalendarTab | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/tax/ExemptionCaptureModal.tsx:123` | tax/ExemptionCaptureModal | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/tax/ExemptionCaptureModal.tsx:127` | tax/ExemptionCaptureModal | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/tax/ExemptionPeriodsTab.tsx:97` | tax/ExemptionPeriodsTab | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/tax/ExemptionPeriodsTab.tsx:101` | tax/ExemptionPeriodsTab | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/tax/RatesTab.tsx:80` | tax/RatesTab | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/tax/RatesTab.tsx:84` | tax/RatesTab | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/tax/RatesTab.tsx:153` | tax/RatesTab | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/tax/SimulatorTab.tsx:64` | tax/SimulatorTab | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/warehouse/AsnCreateModal.tsx:163` | warehouse/AsnCreateModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/warehouse/AsnCreateModal.tsx:215` | warehouse/AsnCreateModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/warehouse/AsnsTab.tsx:239` | warehouse/AsnsTab | filtro Desde/Hasta (DateRangeFilter → DateField) | ya tenía calendario |
| `web-app/src/features/warehouse/ChangedCountModal.tsx:158` | warehouse/ChangedCountModal | fecha y hora (DateTimeField) | ya tenía calendario; **hora arreglada** (ícono de reloj con selector; tocar la hora vacía lo abre) |
| `web-app/src/features/warehouse/ChangedCountModal.tsx:162` | warehouse/ChangedCountModal | fecha y hora (DateTimeField) | ya tenía calendario; **hora arreglada** (ícono de reloj con selector; tocar la hora vacía lo abre) |
| `web-app/src/features/warehouse/CycleCountFilterBar.tsx:89` | warehouse/CycleCountFilterBar | filtro Desde/Hasta (DateRangeFilter → DateField) | ya tenía calendario |
| `web-app/src/features/warehouse/DockAppointmentsTab.tsx:27` | warehouse/DockAppointmentsTab | fecha y hora (DateTimeField) | ya tenía calendario; **hora arreglada** (ícono de reloj con selector; tocar la hora vacía lo abre) |
| `web-app/src/features/warehouse/DockAppointmentsTab.tsx:164` | warehouse/DockAppointmentsTab | fecha y hora en formulario (DateTimeInput → DateTimeField) | ya tenía calendario; **hora arreglada** (ícono de reloj con selector; tocar la hora vacía lo abre) |
| `web-app/src/features/warehouse/DockAppointmentsTab.tsx:167` | warehouse/DockAppointmentsTab | fecha y hora en formulario (DateTimeInput → DateTimeField) | ya tenía calendario; **hora arreglada** (ícono de reloj con selector; tocar la hora vacía lo abre) |
| `web-app/src/features/warehouse/DockAppointmentsTab.tsx:259` | warehouse/DockAppointmentsTab | fecha y hora en formulario (DateTimeInput → DateTimeField) | ya tenía calendario; **hora arreglada** (ícono de reloj con selector; tocar la hora vacía lo abre) |
| `web-app/src/features/warehouse/DockAppointmentsTab.tsx:262` | warehouse/DockAppointmentsTab | fecha y hora en formulario (DateTimeInput → DateTimeField) | ya tenía calendario; **hora arreglada** (ícono de reloj con selector; tocar la hora vacía lo abre) |
| `web-app/src/features/warehouse/DockAppointmentsTab.tsx:392` | warehouse/DockAppointmentsTab | filtro Desde/Hasta (DateRangeFilter → DateField) | ya tenía calendario |
| `web-app/src/features/warehouse/ExitNoticeCreateModal.tsx:101` | warehouse/ExitNoticeCreateModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/warehouse/ExitNoticesTab.tsx:131` | warehouse/ExitNoticesTab | filtro Desde/Hasta (DateRangeFilter → DateField) | ya tenía calendario |
| `web-app/src/features/warehouse/InventoryFilterBar.tsx:95` | warehouse/InventoryFilterBar | filtro Desde/Hasta (DateRangeFilter → DateField) | ya tenía calendario |
| `web-app/src/features/warehouse/OfferEditorModal.tsx:136` | warehouse/OfferEditorModal | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/warehouse/OfferEditorModal.tsx:140` | warehouse/OfferEditorModal | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/warehouse/PickBatchesPanel.tsx:212` | warehouse/PickBatchesPanel | filtro Desde/Hasta (DateRangeFilter → DateField) | ya tenía calendario |
| `web-app/src/features/warehouse/PriceListEditorModal.tsx:109` | warehouse/PriceListEditorModal | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/warehouse/PriceListEditorModal.tsx:113` | warehouse/PriceListEditorModal | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/warehouse/PurchaseOrderDetailScreen.tsx:243` | warehouse/PurchaseOrderDetailScreen | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/warehouse/PurchaseOrderDetailScreen.tsx:247` | warehouse/PurchaseOrderDetailScreen | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/warehouse/PurchaseOrderListScreen.tsx:202` | warehouse/PurchaseOrderListScreen | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/warehouse/PurchaseOrderListScreen.tsx:205` | warehouse/PurchaseOrderListScreen | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/warehouse/PurchaseOrderListScreen.tsx:443` | warehouse/PurchaseOrderListScreen | filtro Desde/Hasta (DateRangeFilter → DateField) | ya tenía calendario |
| `web-app/src/features/warehouse/ReceiptDateField.tsx:29` | warehouse/ReceiptDateField | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/warehouse/ReceiptFilterBar.tsx:53` | warehouse/ReceiptFilterBar | filtro Desde/Hasta (DateRangeFilter → DateField) | ya tenía calendario |
| `web-app/src/features/warehouse/ReceiptLineCaptureModal.tsx:164` | warehouse/ReceiptLineCaptureModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/warehouse/ReceiptLineCaptureModal.tsx:167` | warehouse/ReceiptLineCaptureModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/warehouse/ReceiptLinesEditor.tsx:201` | warehouse/ReceiptLinesEditor | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/warehouse/ReceiptLinesEditor.tsx:208` | warehouse/ReceiptLinesEditor | fecha (DateField del kit) | ya tenía calendario |
| `web-app/src/features/warehouse/ReceiptSplitModal.tsx:157` | warehouse/ReceiptSplitModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/warehouse/ResolveShortageModal.tsx:231` | warehouse/ResolveShortageModal | fecha en formulario (DateInput → DateField) | ya tenía calendario |
| `web-app/src/features/warehouse/TransfersAdjustmentsScreen.tsx:90` | warehouse/TransfersAdjustmentsScreen | filtro Desde/Hasta (DateRangeFilter → DateField) | ya tenía calendario |
| `web-app/src/features/warehouse/dispatchBoard/DispatchBoard.tsx:375` | warehouse/dispatchBoard/DispatchBoard | filtro Desde/Hasta (DateRangeFilter → DateField) | ya tenía calendario |
| `web-app/src/kernel/custom-fields/CustomFieldFilters.tsx:87` | kernel/custom-fields/CustomFieldFilters | filtro Desde/Hasta (DateRangeFilter → DateField) | ya tenía calendario |
| `web-app/src/kernel/ui/DateRangeFilter.tsx:85` | kernel/ui/DateRangeFilter | fecha (DateField del kit) | kit (interno) |
| `web-app/src/kernel/ui/DateRangeFilter.tsx:89` | kernel/ui/DateRangeFilter | fecha (DateField del kit) | kit (interno) |
| `web-app/src/kernel/ui/DateTimeField.tsx:107` | kernel/ui/DateTimeField | fecha (DateField del kit) | kit (interno) |
| `web-app/src/kernel/ui/DateTimeField.tsx:144` | kernel/ui/DateTimeField | hora (`<input type="time">` del navegador) | ya tenía selector (reloj del navegador); **mejorado**: tocar el campo vacío lo abre |
| `web-app/src/kernel/ui/DateTimeField.tsx:163` | kernel/ui/DateTimeField | hora (`<input type="time">` del navegador) | ya tenía selector (reloj del navegador); **mejorado**: tocar el campo vacío lo abre |
| `web-app/src/kernel/ui/Form.tsx:206` | kernel/ui/Form | hora (`<input type="time">` del navegador) | ya tenía selector (reloj del navegador); **mejorado**: tocar el campo vacío lo abre |
| `web-app/src/kernel/ui/Form.tsx:207` | kernel/ui/Form | hora (`<input type="time">` del navegador) | ya tenía selector (reloj del navegador); **mejorado**: tocar el campo vacío lo abre |
| `web-app/src/kernel/ui/Form.tsx:228` | kernel/ui/Form | fecha (DateField del kit) | kit (interno) |
| `web-app/src/kernel/ui/Form.tsx:253` | kernel/ui/Form | fecha y hora (DateTimeField) | ya tenía calendario; **hora arreglada** (ícono de reloj con selector; tocar la hora vacía lo abre) |

## Lo que no se verificó

- El calendario de `app-almacen` y de `app-cliente` en un teléfono o Zebra de verdad: se miró en el navegador (react-native-web) y con las pruebas
  de jest. En el navegador `onPressIn` del campo no existe (react-native-web no lo pasa), así que «tocar el campo vacío» se prueba con jest y en el
  recorrido visual se usa el ícono.
- El selector de hora del navegador (`showPicker`) no sale en las capturas de Playwright (es una ventana del navegador); se comprobó que el ícono
  existe, que está dentro del campo y que no da errores.
