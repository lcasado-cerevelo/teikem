# 63 — Nombres de sistema: informes, indicadores, gráficos, roles y «Formato estándar» en el idioma de la pantalla

<!-- kemi:staff -->

Fase F5 del plan de mensajes bilingües (2026-12-03). Hay nombres que **no los escribe una persona: los siembra la plataforma** en cada compañía. Hasta ahora salían siempre en español, aunque la pantalla estuviera en inglés. Esta fase los muestra en el idioma de quien mira:

1. los **informes** (Vistas), **indicadores** y **gráficos** que vienen de fábrica («Actividad reciente», «Usuarios activos», «Envíos por estatus»…), también en el **Pulso del día**;
2. los **roles de plantilla** que cada compañía recibe al crearse («Despachador», «Facturación», «Admin de compañía»…), en la lista de roles, en los selectores y en los chips de cada usuario;
3. la plantilla de exportación **«Formato estándar»** que cada compañía recibe sola.

La regla es la de siempre: **¿quién va a leer esto?** Lo lee quien hace la petición, así que sale en el idioma de **su pantalla**.

| Qué | Lo lee | Idioma |
|---|---|---|
| Nombre de un informe, indicador o gráfico de sistema (listas, ficha, valor, Pulso) | Quien mira la pantalla | El de la **petición** |
| Gráfico de la compañía sembrado (los dos con clave de siembra) mientras conserve su nombre | Quien mira la pantalla | El de la **petición** |
| Nombre de un rol de plantilla (lista de roles, selectores, chips, bitácora de cambios, destinatarios de reglas de aviso, historial de avisos enviados) | Quien mira la pantalla | El de la **petición** |
| Nombre de la plantilla «Formato estándar» (lista, ficha y nombre de plantilla que devuelve cada exportación) | Quien exporta | El de la **petición** |
| Lo que una persona creó o **renombró** (un informe propio, un rol propio, una plantilla renombrada) | Quien lo abre | **Nunca cambia** |

> **Cómo funciona.** El sistema sigue **guardando** el nombre en español y lo **traduce al mostrarlo**. No se cambió ninguna fila de la base: el nombre guardado es la llave con la que el resembrado, las correcciones por nombre y la propagación de permisos encuentran cada cosa. Por eso un rol de plantilla se guarda con su clave interna (`Dispatcher`) y se muestra «Despachador» o «Dispatcher» según el idioma. **En español no cambia nada**: lo único que se traduce es la pantalla en inglés.

> **Solo lo sembrado y sin tocar.** Se traduce un elemento solo si **(a)** lo sembró la plataforma y conserva **exactamente** su nombre y **(b)** el diccionario tiene esa frase exacta. Si alguien lo renombró, aunque sea a otra frase conocida, sale **tal cual**. Un nombre sin traducción sale en español, nunca vacío ni con error. Un nombre **nunca** se traduce a medias (no se usan plantillas con huecos).

> **Qué no cambió.** No hay `db-update`, ni permisos, módulos o estatus nuevos. Los **encabezados de columna** de las plantillas de exportación y de las integraciones de salida **no se tocan**: son contrato con terceros (QuickBooks y otros sistemas). El nombre del rol que se manda al asignar roles sigue siendo el guardado (`Dispatcher`).

> **Qué no está en esta fase.** Kemi y la FAQ en inglés se hicieron en la fase F7 ([capítulo 65](65-kemi-y-faq-en-ingles.md)) y la paridad es/en de las pantallas en la fase F8 ([capítulo 66](66-paridad-de-idiomas-del-frontend.md)). Los anuncios en español e inglés se hicieron en la fase F6 ([capítulo 64](64-anuncios-bilingues.md)). Ver «Lo que queda fuera de este lote» en [mensajes-f5-decisiones.md](../mensajes-f5-decisiones.md).

Los nombres de menús y botones se citan como los ve quien tiene la interfaz en inglés; el nombre en español va entre paréntesis la primera vez. La [FAQ](faq.md#mensajes-bilingües-f5) tiene las preguntas de este capítulo. Decisiones y pruebas del lote: [mensajes-f5-decisiones.md](../mensajes-f5-decisiones.md). Cómo se resuelve el idioma de una petición: [capítulo 59](59-idioma-de-los-mensajes.md). El idioma guardado de cada persona: [capítulo 60](60-idioma-preferido.md). Informes programados y CSV: [capítulo 61](61-informes-csv-y-resultados-bilingues.md). Importaciones y bandeja: [capítulo 62](62-avisos-al-chofer-historial-e-importaciones-bilingues.md).

## 1. Qué hace y quién puede

No hay **permiso nuevo ni módulo nuevo**: cada pantalla usa el suyo. El idioma se aplica solo; no se enciende ni se configura.

| Funcionalidad | Permiso | Módulo | Dónde |
|---|---|---|---|
| Informes con su nombre en el idioma de la pantalla | `analytics.view` (crear y editar: `analytics.manage`) | `ANALYTICS` | Analytics → **Views & reports** (Análisis → Vistas e informes); `GET /api/v1/analytics/reports` y `…/reports/{id}` |
| Indicadores | `analytics.view` | `ANALYTICS` | Analytics → **Indicators** (Análisis → Indicadores); `GET /api/v1/analytics/indicators` y su valor |
| Gráficos | `analytics.view` | `ANALYTICS` | Analytics → **Charts** (Análisis → Gráficos); `GET /api/v1/analytics/charts` y sus datos |
| Indicadores y gráficos del Pulso | `pulse.indicators` y `pulse.charts` (cada panel lleva el suyo) | Sin módulo propio en el controlador | **Day pulse** (Pulso del día); `GET /api/v1/analytics/pulse` |
| Lista de roles | Cualquier persona con sesión (crear, editar y borrar: `admin.roles`) | Sin módulo propio | System → **Roles & users** (Sistema → Roles y usuarios) → pestaña Roles; `GET /api/v1/roles`, campo `displayName` |
| Roles de cada usuario (chips y selector) | `admin.users` | Sin módulo propio | Roles & users → pestaña Users; `GET /api/v1/users`, campo `roleLabels` |
| Plantillas de exportación | Ver: `billing.view`, `cod.view`, `driverpay.view` o `purchasing.view`; crear, cambiar y desactivar: `billing.export` o `purchasing.manage` | Alguno de `BILLING`, `COD`, `LTL_GROUND`, `PURCHASING`, `WMS_LOTSERIAL` | Ventana «Exportar» de cada corrida y su «Configurar…»; `GET /api/v1/export-templates` |
| Nombre de la plantilla que devuelve cada exportación | `billing.export` (facturación y despachos), `purchasing.manage` (compras), `cod.remit` (remesa COD), `driverpay.export` (liquidación) | `BILLING`, `PURCHASING`, `WMS_LOTSERIAL`, `COD`, `LTL_GROUND` | Accounting → Billing, Purchase accounting, Dispatch accounting, COD y Driver settlement (Contabilidad → Facturación, Contabilización de compras, Contabilización de despachos, Procesar entregas y Liquidación a choferes); campo `templateName` |

## 2. Cómo se usa

### 2.1 Informes, indicadores y gráficos

Con la pantalla en inglés, en Analytics → **Views & reports** el informe «Actividad reciente» se ve **Recent activity**, «Kárdex de movimientos» se ve **Movement ledger** y «Clientes» se ve **Clients**. En **Indicators**, «Usuarios activos» se ve **Active users**; en **Charts**, «Valor de inventario por categoría» se ve **Inventory value by category** (capturas `frontend/img/f5-informes-en.png`, `f5-indicadores-en.png` y `f5-graficos-en.png`; en español, las `-es`).

Qué se traduce:

- El **nombre** en la lista, en la ficha de un informe, en el valor de un indicador y en los datos de un gráfico.
- El mismo nombre en el **Pulso del día** (capturas `f5-pulso-en.png` y `f5-pulso-en-oscuro.png`).
- La **lista de informes** se ordena por el nombre que se ve: en inglés, los de sistema primero y luego por orden alfabético del nombre en inglés. Las listas de indicadores y de gráficos **conservan su orden de siempre** (orden de la lista y, dentro de él, el nombre guardado en español): en inglés, dentro de un mismo grupo, puede no quedar alfabético.

Qué **no** se traduce:

- Un informe, indicador o gráfico que **creó una persona**, aunque se llame igual que uno de fábrica.
- Un indicador o gráfico de sistema cuyo nombre alguien cambió directo en la base.
- Los nombres que ya venían traducidos desde antes (ventas, rentas y finanzas): siguen igual.
- Las **descripciones**: ya eran bilingües y no cambian.

**Los dos gráficos sembrados en la compañía.** «Valor de inventario por categoría» y «Movimientos de inventario por tipo» no son de sistema: la compañía los tiene y los puede editar. Se traducen **mientras conserven su nombre sembrado**. Si una persona los renombra (aunque sea a otra frase del diccionario), desde ahí salen tal cual en los dos idiomas. Si abre uno con la pantalla en inglés y lo **guarda sin tocar el nombre**, el nombre guardado sigue en español y sigue traduciéndose: abrir y guardar en inglés no lo renombra.

Los nombres que este diccionario traduce están en la sección 8.

### 2.2 Roles de plantilla

Cada compañía recibe al crearse los roles de las plantillas del sistema. La base los guarda con una **clave interna** y la pantalla los muestra con su etiqueta:

| Clave guardada | Español | Inglés |
|---|---|---|
| `TenantAdmin` | Admin de compañía | Tenant admin |
| `Dispatcher` | Despachador | Dispatcher |
| `Billing` | Facturación | Billing |
| `Sales` | Ventas | Sales |
| `SalesSupervisor` | Supervisor de ventas | Sales supervisor |
| `SalesOffice` | Oficina de ventas | Sales office |
| `WarehouseOperator` | Operador de almacén | Warehouse operator |
| `CustomerService` | Servicio al cliente | Customer service |
| `Driver` | Chofer | Driver |
| `ReadOnly` | Solo lectura | Read only |

Dónde se ve la etiqueta:

- La **lista de roles** (Roles & users → pestaña **Roles**), la ventana de editar y la de borrar. La lista se ordena en pantalla por el nombre que se ve.
- Los **chips de rol** de cada usuario (pestaña **Users**) y el **selector de roles** al crear un usuario o cambiarle los roles (capturas `frontend/img/f5-lista-roles-en.png`, `f5-lista-roles-en-oscuro.png` y `f5-nuevo-usuario-roles-en.png`).
- Los roles que se ofrecen para **compartir** una vista, indicador o gráfico (Who sees it / «Quién lo ve») y como **destinatarios de una regla de aviso**.
- En **Send notices** (Enviar avisos), el resumen de a quién se envió (se guarda con el texto del idioma de quien envía; no se vuelve a traducir) y en el chat, la lista de roles y el título del grupo que se crea desde un rol (también queda guardado con el idioma de quien lo crea).
- En **Security & audit** (Seguridad y auditoría), el renglón de cambios de un rol nombra al rol en el idioma de la pantalla. Los renglones de los permisos de un rol no cambian.
- En la columna de roles de los datos de usuarios (por ejemplo, el informe «Usuarios de la compañía»).

Lo que **no** cambia: un rol que la compañía **renombró** o **creó** sale tal cual en los dos idiomas. Lo que se manda al asignar roles (`PUT /api/v1/users/{id}/roles`) sigue siendo el nombre guardado (`Dispatcher`); la pantalla lo hace sola.

**Al guardar un rol.** El editor muestra «Despachador». Si usted lo abre y guarda sin tocar el nombre, el nombre no cambia y la clave `Dispatcher` se conserva (de ella dependen la propagación de permisos nuevos y los scripts de actualización). Si escribe otro nombre, sí se renombra y desde ahí sale tal cual.

### 2.3 Plantilla de exportación «Formato estándar»

La primera vez que una compañía consulta un alcance (facturación, remesa COD, liquidación a choferes, contabilización de compras o de despachos) recibe una plantilla con todas las columnas, guardada como «Formato estándar». Con la pantalla en inglés se ve **Standard format** en la lista de plantillas, en la ventana «Exportar» (selector **Template**, captura `frontend/img/f5-plantilla-exportacion-en.png`) y en el nombre de plantilla que devuelve cada exportación (`templateName`).

- Se traduce solo si el nombre guardado es **exactamente** «Formato estándar». Renombrada («Formato QuickBooks», «formato estándar»), sale tal cual.
- **Los encabezados de columna no se traducen.** El archivo (CSV o TXT) sale igual en los dos idiomas: encabezados, delimitador, fechas y nombre de archivo.
- Al editar la plantilla con la pantalla en inglés y guardar sin tocar el nombre, el nombre guardado se conserva.
- **Nombre repetido.** No se puede crear (ni renombrar a) una plantilla con el nombre con el que se **muestra** otra. Con la pantalla en inglés, crear «Standard format» junto a una «Formato estándar» sin renombrar da el 409 «Ya existe una plantilla con ese nombre.» (sección 4).

### 2.4 Informe programado por correo

El código del envío del informe pasa el nombre por el mismo traductor, con el idioma de cada grupo de destinatarios. **Hoy no cambia nada en la práctica**: un informe de sistema no se puede programar ni enviar («Enviar ahora» lo rechaza y el envío programado solo toma informes propios), y un informe propio sale tal cual.

### 2.5 Lo ya guardado

No se migró nada. Todo se traduce **al mostrarlo**, también lo que se sembró antes de esta fase. Una compañía nueva siembra los nombres en español, como siempre.

### 2.6 Etiqueta del campo en el motivo de la bandeja de integraciones

Un cambio relacionado, **ajeno al plan de la F5**, está en el mismo árbol de trabajo y lo documenta el [capítulo 62](62-avisos-al-chofer-historial-e-importaciones-bilingues.md), sección 2.5: en el motivo de la bandeja el nombre del campo del archivo (`pieceNumber`) sale con la etiqueta de la pantalla de importar, en el idioma de quien mira («N.º de pieza (label)» / «Piece no. (label)»). En español también cambia. Lo guardado sigue con la llave. Aquí solo se anota para que quien compare la F4 con la F5 no se sorprenda.

## 3. Qué se traduce y qué no

| Se traduce | No se traduce |
|---|---|
| Nombre de los informes, indicadores y gráficos de sistema, con la frase exacta en el diccionario | Lo que creó o renombró una persona |
| Los dos gráficos sembrados de la compañía, mientras conserven su nombre | Esos mismos gráficos una vez renombrados |
| Etiqueta de los 10 roles de plantilla | Un rol renombrado o propio; el nombre guardado que se manda al servidor (`Dispatcher`) |
| «Formato estándar» mientras no se renombre | Los encabezados de columna de cualquier plantilla de exportación o integración |
| Etiqueta del campo en el motivo de la bandeja (capítulo 62, sección 2.5) | Los nombres de archivo y los valores del archivo |
| El nombre en el idioma de la **petición** | El resumen de destinatarios de un aviso enviado y el título de un grupo ya creado (quedan en el idioma de quien los creó) |

## 4. Validaciones y mensajes

Esta fase **no agrega mensajes de error nuevos** ni campos nuevos. Con la pantalla en inglés cada mensaje sale en inglés; `code` no cambia. Estos son los que tocan los nombres de este capítulo (el texto exacto sale del código):

| Campo / caso | Regla | Mensaje en español | Inglés | HTTP |
|---|---|---|---|---|
| `name` de una plantilla de exportación | No se repite entre las activas del alcance, sin distinguir mayúsculas ni acentos; **desde la F5 tampoco** el nombre con que se muestra la «Formato estándar» sin renombrar | Ya existe una plantilla con ese nombre. | A template with that name already exists. | 409 |
| `publicId` de la plantilla | Debe existir y estar activa | Plantilla de exportación no encontrada. | Export template not found. | 404 |
| `name` de un rol | Obligatorio | El nombre es obligatorio. | The name is required. | 400 (`errors.name`) |
| `name` de un rol nuevo | No se repite en la compañía (compara el nombre **guardado**) | Ya existe el rol '{nombre}'. | The role '{0}' already exists. | 409 |
| Rol con usuarios | No se borra mientras tenga usuarios | El rol tiene usuarios asignados; reasígnelos antes de eliminarlo. | The role has assigned users; reassign them before deleting it. | 409 |
| `name` de una vista, indicador o gráfico nuevo | Obligatorio | El nombre es obligatorio. | The name is required. | 400 (`errors.name`) |
| `name` de una vista | No se repite entre las activas de la misma fuente (compara el nombre **guardado**) | Ya existe una vista '{nombre}' para {fuente}. | A view '{0}' already exists for {1}. | 409 |
| `name` de un indicador | No se repite entre los activos (compara el nombre **guardado**) | Ya existe el indicador '{nombre}'. | The indicator '{0}' already exists. | 409 |
| `name` de un gráfico | No se repite entre los activos (compara el nombre **guardado**) | Ya existe el gráfico '{nombre}'. | The chart '{0}' already exists. | 409 |
| Sin sesión | — | No autenticado. | Not authenticated. | 401 |
| Sin el permiso de la sección 1 | — | No tiene permiso para esta acción. | You do not have permission for this action. | 403 |
| El módulo no está encendido | — | El módulo '{módulo}' no está habilitado para esta compañía. | The '{módulo}' module is not enabled for this company. | 403 |

> **Ojo con los nombres repetidos.** Solo las plantillas de exportación comparan también el nombre que se **muestra**. En roles, vistas, indicadores y gráficos la comparación es con el nombre **guardado** (en español): con la pantalla en inglés se puede crear, por ejemplo, un indicador propio «Active users» junto al de sistema «Usuarios activos» (que se ve «Active users»). No da error; en la lista se verán dos iguales. Si pasa, renombre el propio.

## 5. Estatus y transiciones

Esta fase **no agrega estatus ni transiciones** y no bloquea ninguna acción: solo cambia el texto con que se muestran algunos nombres. Las acciones sobre estos elementos siguen como estaban: los informes, indicadores y gráficos **de sistema** no se editan ni se eliminan («Los elementos por default de la plataforma no se editan ni se eliminan.», 403); un rol no se borra con usuarios asignados; una plantilla de exportación se desactiva, no se borra, y no se desactiva la última del alcance.

## 6. Preguntas frecuentes

**Con la pantalla en inglés, un informe sigue en español.**
O lo creó una persona (no se traduce), o alguien renombró el de fábrica, o su nombre no está en el diccionario. Copie el nombre completo y repórtelo a soporte: si es de fábrica, se agrega.

**¿Por qué el rol se ve «Dispatcher» en inglés pero al asignarlo el sistema usa el mismo nombre?**
Porque `Dispatcher` es la clave guardada y también la etiqueta en inglés. En español se ve «Despachador» y se sigue mandando `Dispatcher`. Es normal.

**Renombré un rol a «Despachador» y ahora hay dos iguales.**
Crear un rol compara el nombre guardado, que no es «Despachador» sino `Dispatcher`: no avisa. Renombre el rol propio para distinguirlos. Pasa igual con informes, indicadores y gráficos (sección 4).

**Guardé la plantilla «Standard format» y el archivo salió con los mismos encabezados de siempre.**
Es lo esperado: el nombre se traduce, los encabezados de columna no (son contrato con QuickBooks u otros sistemas).

**El indicador sale con otro nombre en el Pulso que en la lista.**
No debería: los dos usan el mismo traductor. Si lo ve, recargue la pantalla; si sigue, repórtelo con una captura.

**¿Se tradujo lo que ya estaba guardado?**
Se **muestra** traducido; la base no cambió.

## 7. Para soporte

Cómo comprobar un caso (API de pruebas, nunca producción):

1. **Informes:** `GET /api/v1/analytics/reports` con `Accept-Language: en` y con `es`; compare `name`. Los de sistema cambian; los propios no.
2. **Roles:** `GET /api/v1/roles` con los dos idiomas; `name` es siempre la clave y `displayName` es la que se muestra. `GET /api/v1/users`: `roles` y `roleLabels` van en el mismo orden.
3. **Plantilla:** `GET /api/v1/export-templates?scope=BILLING` con los dos idiomas; cambia `name`; las columnas no.
4. **En la base:** `ReportDefinition.Name`, `IndicatorDefinition.Name`, `ChartDefinition.Name`, `Role.Name` y `ExportTemplate.Name` no cambian de idioma.

| Dato | En la base | En la respuesta |
|---|---|---|
| `ReportDefinition.Name` / `IndicatorDefinition.Name` (`IsSystem = 1`) | Español | Idioma de la petición |
| `ChartDefinition.Name` (de sistema, o con `SeedKey` sin renombrar) | Español | Idioma de la petición |
| `Role.Name` de plantilla | Clave interna (`Dispatcher`) | `name` = la clave; `displayName` = etiqueta en el idioma de la petición |
| `ExportTemplate.Name` = «Formato estándar» | Español | Idioma de la petición |
| `Announcement.AudienceText` | Texto en el idioma de quien envió | Tal cual |

## 8. Nombres de fábrica que traduce el diccionario

Estas son las frases exactas (español como se guarda → inglés). Los informes, indicadores y gráficos de ventas, rentas y finanzas que ya tenían traducción desde antes no se repiten aquí. «Accesos fallidos» y «Documentos por vencer» son a la vez informe e indicador.

**Vistas e informes** (17 nombres en este diccionario)

| Español (como se guarda) | Inglés |
|---|---|
| Actividad reciente | Recent activity |
| Accesos fallidos | Failed access attempts |
| Usuarios de la compañía | Company users |
| Cambios por usuario y acción | Changes by user and action |
| Clientes | Clients |
| Envíos | Shipments |
| Vehículos | Vehicles |
| Documentos por vencer | Expiring documents |
| Rutas | Routes |
| Inventario | Inventory |
| Inventario bajo mínimo | Inventory below minimum |
| Productos por cliente dueño | Products by owning client |
| Kárdex de movimientos | Movement ledger |
| Movimientos por tipo y producto | Movements by type and product |
| Ajustes de inventario | Inventory adjustments |
| Próximos a vencer | Expiring soon |
| Recepciones con diferencia | Receipts with variance |

**Indicadores** (23 nombres en este diccionario)

| Español (como se guarda) | Inglés |
|---|---|
| Cambios registrados | Recorded changes |
| Permisos denegados | Permissions denied |
| Usuarios activos | Active users |
| Usuarios sin MFA | Users without MFA |
| Clientes activos | Active clients |
| Envíos en curso | Shipments in progress |
| COD por cobrar | COD to collect |
| Órdenes de trabajo abiertas | Open work orders |
| Envíos sin chofer asignado | Shipments without an assigned driver |
| Envíos en excepción | Shipments in exception |
| Envíos con SLA en riesgo | Shipments with SLA at risk |
| Entregas dentro del SLA | Deliveries within SLA |
| Rutas sobre el máximo de paradas | Routes over the stop limit |
| Productos activos | Active products |
| Inventario disponible | Available inventory |
| Movimientos registrados | Recorded movements |
| Valor de inventario a costo | Inventory value at cost |
| Productos bajo mínimo | Products below minimum |
| Valor de inventario a venta | Inventory value at sale price |
| Tareas de almacén pendientes | Pending warehouse tasks |
| Unidades recibidas | Units received |
| Conteos con diferencia | Counts with variance |
| Descuadres pendientes | Pending discrepancies |

**Gráficos** (15 nombres en este diccionario)

| Español (como se guarda) | Inglés |
|---|---|
| Cambios por acción | Changes by action |
| Cambios por usuario | Changes by user |
| Eventos de seguridad por día | Security events per day |
| Usuarios por rol | Users by role |
| Contratos por estatus | Contracts by status |
| Envíos por estatus | Shipments by status |
| Envíos por estado del SLA | Shipments by SLA state |
| Rutas por estatus | Routes by status |
| Valor de inventario por categoría | Inventory value by category |
| Disponible por categoría | Available by category |
| Movimientos por tipo | Movements by type |
| Movimientos por usuario | Movements by user |
| Productos por categoría | Products by category |
| Movimientos por día | Movements per day |
| Movimientos de inventario por tipo | Inventory movements by type |

## 9. Para desarrolladores

- **Informes, indicadores y gráficos:** `SeededNameText` (`src/Teikem.Infrastructure/Localization/SeededNameText.cs`): `IsSeeded(…)` decide si el nombre es el sembrado (`IsSystem`, o gráfico con `SeedKey` que conserva el nombre de `SystemAnalyticsSeeder`), `Show(…)` / `ShowName(…)` traduce **solo con la frase exacta** del diccionario y solo en inglés, y `KeepStoredIfShown(…)` conserva el nombre guardado cuando la pantalla devuelve el traducido. `AnalyticsService` lo aplica al armar los DTO (`ReportDto`, `AnalyticsDefinitionDto`, `IndicatorValueDto`, `ChartDataDto`) y al guardar. El diccionario es `Localization/en/nombres-analisis.json`; los nombres de `SalesAnalyticsRules`, `RentalAnalyticsRules` y `FinanceAnalyticsRules` tienen su traducción en `sales.json`, `wms-a.json`, `wms-b.json` y `system-analytics.json`.
- **Roles y «Formato estándar»:** `TemplateNameText` (`Localization/TemplateNameText.cs`): `Role(nombre, idioma)` usa `PermissionCatalog.RoleTemplateLabels` (es/en) y devuelve el nombre tal cual si no es una plantilla; `IsShownRoleName(…)` evita renombrar un rol cuando el editor devuelve la etiqueta mostrada; `ExportTemplate(…)` e `IsShownExportTemplateName(…)` hacen lo mismo con «Formato estándar» (`Localization/en/nombres-plantillas.json`). `RoleDto.DisplayName` y `UserSummaryDto.RoleLabels` son campos nuevos del API (opcionales): el cliente generado de la web (`schema.d.ts`) los trae y la web usa `displayName || name`.
- **Un sitio nuevo que muestre el nombre de un rol** debe pasar por `TemplateNameText.Role(nombre, tenant.Lang)`; uno que muestre el nombre de un informe, indicador o gráfico, por `ShowName`. Lo que se **guarda** (el resumen de un aviso, el título de un grupo) queda en el idioma de quien lo crea.
- **Cobertura:** la clase `TemplateNameTexts` (termina en «Texts») y los argumentos `name` de las funciones locales `Report`, `Indicator` y `Chart` de `SystemAnalyticsSeeder` los cosecha `MessageHarvester` (región «F5 (K1)»); `MessageCoverageTests` exige su versión en inglés. **No vigila** un nombre sembrado que llegue por otra vía.
- **Etiqueta de campo en la bandeja:** `ImportResultText.FieldLabel(campo, idioma)` (tabla `FieldLabels`); ver el capítulo 62, sección 2.5.
