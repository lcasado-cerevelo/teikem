# Libreto de pruebas manuales — Proceso de Advance Solutions y lo nuevo (Lotes 243 a 249)

**Para quién es:** cualquier persona que vaya a probar Teikem, aunque no haya visto el sistema antes. Se puede repartir entre varias personas (ver 0.1).
**Qué cubre:** (**Parte 1**) el recorrido completo de punta a punta del proceso de Advance Solutions: productos e inventario, compras importadas de QuickBooks, recibo, venta con el asistente, almacén, facturación y exportación a QuickBooks, y análisis de ventas; (**Parte 2**) lo nuevo de los Lotes 243 a 249: correo con la orden completa, rutas de venta, cadenas, compras con plantilla y órdenes de compra a QuickBooks, precios especiales y ofertas, documentos con vigencia y exención de IVU, y modificaciones de órdenes de venta; (**Parte 3**) un recorrido de integración que encadena todo.
**Dónde se prueba:** SOLO en el ambiente de **pruebas** (TEST, `https://test.advancelogisticspr.com`) o en staging. **Nunca en producción.**
**Fecha del libreto:** 2026-11-30 (libreto 16 de numeración, Lotes 250 a 253: 2026-12-02). Los nombres de pantallas y botones salen de `es.json` (la web en español) y de los capítulos del manual de esa fecha; si en pantalla ves otro texto, anótalo como hallazgo (anexo C).

> ## Reglas de seguridad (léelas antes de empezar)
> 1. **Solo TEST o staging, nunca producción.** Mira la cinta o etiqueta del ambiente: debe decir TEST o STAGING. Si dice otra cosa, **detente**.
> 2. **Nada de correos reales a clientes.** En TEST todo correo a una dirección que **no** sea `@cerevelo.com` se **desvía a `teikem@cerevelo.com`** por diseño (`Email:RedirectTo`). Eso **no es un error**: no lo arregles ni pidas agregar dominios. Aun así, el correo de TEST sale por la cuenta real del dueño, que tiene un tope de 300 correos al día: **haz solo los envíos que el libreto pide, una vez cada uno**, y nunca en bucle.
> 3. **No uses datos reales de clientes.** Todo cliente, producto, proveedor, ruta o cadena de este libreto lleva el prefijo **PRUEBA-**. Los correos de prueba son direcciones del propio equipo (por ejemplo `teikem+cliente-prueba-farm-1@cerevelo.com`) y los teléfonos son inventados. Como TEST nace de una copia de producción, el script de preparación (`scripts/pruebas/preparar-datos-libreto.sql`, anexo H.0) **cambia los correos de todos los clientes de la base** a `teikem+cliente-<nombre>@cerevelo.com`, para que ningún correo le llegue a un cliente real: si en la ficha de un cliente real ves un correo así, es por diseño. No uses archivos de otros ambientes ni los archivos del video demo (traen datos de la empresa).
> 4. **Las contraseñas reales y los PIN nunca se anotan en este libreto** (ni en capturas: en una captura donde se escriba la contraseña, tapa el campo o no uses el ojito para verla). **La única contraseña anotada es la genérica de los nueve usuarios `PRUEBA`** (sección 1.1): es de prueba, es la misma para los nueve y esos usuarios solo existen en TEST o en copias de desarrollo, **nunca en producción**.
> 5. **Nada de QuickBooks real.** Los archivos `.iif` que bajes se importan, si se importan, **solo en una copia de prueba de QuickBooks Desktop**, nunca en la de la empresa.
> 6. Este libreto **crea, recibe, vende, factura y despacha mercancía de prueba**. Los datos no se borran (solo se dan de baja): la numeración se gasta. Por eso conviene hacerlo una sola vez en una base que el equipo pueda reponer (ver anexo F, "Qué sigue pendiente de validar").

---

## 0. Cómo usar este libreto

1. Haz primero la **Preparación (sección 1)**. Sin ella los libretos no se pueden seguir.
2. **Cada paso lleva una etiqueta de quién lo hace**: **[Administrador]**, **[Supervisor de ventas]**, **[Ventas 1]**, **[Ventas 2]**, **[Oficina]**, **[Almacén]**, **[Consulta]**, **[Editor de clientes]**, **[Solo avisos]** o **[Equipo técnico]** (ver 0.1). Respeta la etiqueta: con usuarios distintos se valida que cada quien vea y haga solo lo suyo.
3. Cada libreto es una tabla de pasos con cinco columnas: **#**, **quién y qué hace**, **con qué datos**, **resultado esperado** y **✔/✘**. Marca ✔ si lo que ves coincide con "Resultado esperado"; ✘ si no. Si pones ✘, apunta en el anexo C qué viste en realidad y toma una captura.
4. Los libretos van **en orden**: lo que se crea y se recibe en los libretos 1 a 3 es lo que se vende, despacha y factura en los libretos 4 a 7; los libretos 8 a 14 usan esos mismos datos. No los reordenes la primera vez. El libreto 15 es independiente (crea sus propios datos), pero necesita los usuarios y las plantillas de la Preparación.
5. Los textos entre comillas angulares son letra exacta de la pantalla (idioma español). Si ves otro texto, anótalo.
6. **Los códigos HTTP no se ven en pantalla.** Cada caso negativo dice el mensaje exacto y el código HTTP que debe dar el servidor. Para confirmar el código, abre las herramientas del navegador (tecla F12, pestaña "Red" o "Network") y mira el estado de la llamada que salió en rojo. Si no puedes mirarlo, marca el paso con ✔ por el mensaje y escribe "código no verificado" en el anexo C. Algunos avisos los pone la propia pantalla **antes** de llamar al servidor (no hay código); el libreto lo dice con «(la pantalla, sin llamada)».
7. Los pasos marcados **[Equipo técnico]** necesitan llamar al API a mano; si no eres de ese equipo, déjalos y anota "pendiente del equipo técnico".
8. Los números de documento se asignan solos (OV-, EMP-, REC-, PO-, FAC-…). Anota el que te toque en el anexo D; el libreto los llama por su letra (V1, Q1, T1…).
9. **Al final de cada libreto de pantallas nuevas hay un paso corto de revisión** de idioma (español/inglés), tema (claro/oscuro) y ancho de 360 px sin scroll horizontal. **Dónde están los selectores** (barra superior, esquina derecha, después de la campanita y antes del círculo con tus iniciales y del botón de salir): **«Tema»** son dos botones sin texto, un sol (**Claro**) y una luna (**Oscuro**), uno junto al otro (el activo se ve resaltado; al pasar el cursor dice «Claro» u «Oscuro»); **«Idioma»** es un botón con un globo y el código **ES** o **EN** (a 360 px solo se ve el globo) que al pulsarlo abre un menú con «Español» y «English». Los dos se recuerdan al volver a entrar. En el menú lateral no están. Para el ancho de 360 px: en el navegador abre las herramientas (F12), activa la vista de dispositivo móvil y fija el ancho en 360; **no debe aparecer barra de desplazamiento horizontal en la página** (una tabla puede desplazarse dentro de su cuadro).

### 0.1 Quién hace qué (reparto de funciones)

| Persona | Qué hace en estas pruebas | Dónde trabaja | Entra con el usuario |
|---|---|---|---|
| **[Administrador]** | Crea productos, importa compras, recibe, factura y aprueba corridas, configura (ajustes, plantillas, reglas de aviso, impuestos). Tiene todos los permisos. | Web | `teikem+prueba-admin@cerevelo.com` |
| **[Supervisor de ventas]** | Cadenas, precios y ofertas, análisis, segunda aprobación de modificaciones, IVU manual. | Web | `teikem+prueba-supervisor@cerevelo.com` |
| **[Ventas 1]** y **[Ventas 2]** | Venden con el asistente. Son las dos personas de las rutas de venta (titular y apoyo). **Ventas 1** además puede escribir precios a mano (`sales.price`); **Ventas 2** no. | Web | `teikem+prueba-ventas1@cerevelo.com` y `teikem+prueba-ventas2@cerevelo.com` |
| **[Oficina]** | Registra modificaciones de órdenes y revisa QuickBooks de ventas. | Web | `teikem+prueba-oficina@cerevelo.com` |
| **[Almacén]** | Recolecta y despacha. No recibe contra orden de compra ni empaca. | Web | `teikem+prueba-almacen@cerevelo.com` |
| **[Consulta]** | Solo mira: sirve para comprobar que **no ve** botones de escritura (casos de permisos). | Web | `teikem+prueba-consulta@cerevelo.com` |
| **[Editor de clientes]** | Puede editar clientes pero **no** tiene permiso de impuestos. | Web | `teikem+prueba-editor-clientes@cerevelo.com` |
| **[Solo avisos]** | Solo puede administrar reglas de aviso (sin ver órdenes). Es opcional. | Web | `teikem+prueba-solo-avisos@cerevelo.com` |
| **[Equipo técnico]** | Llamadas al API y revisión de archivos. | API | El del papel que indique el paso |
| **[Dueño]** | Revisa el buzón `teikem@cerevelo.com` (donde caen los correos de TEST) y autoriza lo que dice "solo con permiso del equipo". | Correo | — |

### Mapa de libretos

| # | Libreto | Dónde | Qué aprendes a verificar |
|---|---|---|---|
| | **PARTE 1 — El proceso de Advance Solutions de punta a punta** | | |
| 1 | Productos e inventario | Almacén → Productos e inventario | Lista con indicadores, buscar, editar, alta desde cero con foto, kit de oferta |
| 2 | Compras: importar de QuickBooks | Contabilidad → Compras | «Revisar», «Importar», estatus, orden bloqueada y su motivo |
| 3 | Recibo | Almacén → Recibo | Recibir contra orden de compra, «Usar posiciones sugeridas», sube el inventario |
| 4 | Venta con el asistente | Contabilidad → Ventas | Cliente, kit y producto suelto, retiro, firma, contraseña |
| 5 | Almacén: recolección y despacho | Almacén → Recolección y empaque | «Despachar» desde la ficha, Kárdex y balance |
| 6 | Facturación y QuickBooks | Contabilidad → Facturación y Ventas → QuickBooks | Corrida, factura, archivo `.iif`, importar en QuickBooks (paso externo) |
| 7 | Análisis de ventas | Análisis → Análisis de ventas | Por representante, movimiento, gráficos, cuotas, importar historial con «Simular» |
| | **PARTE 2 — Lo nuevo (Lotes 243 a 249)** | | |
| 8 | Lote 243: correo con la orden completa | Sistema → Reglas de aviso | Vista previa, destinatarios del evento, registro, copia al cliente |
| 9 | Lote 244: rutas de venta | Análisis de ventas → Configuración; ficha del cliente; orden | Titular y apoyo, vendedor preferido, vendedor de la orden, cuota por ruta, «Por ruta» |
| 10 | Lote 245: cadenas | Listas → Cadenas | Crear, miembros, alta por nombre, filtros, «Por cadena» |
| 11 | Lote 246: compras con plantilla y órdenes de compra a QuickBooks | Compras | Plantilla, importar, archivo IIF de órdenes de compra |
| 12 | Lote 247: precios especiales y ofertas | Fichas de cliente y de cadena; Precios y ofertas | El más bajo gana, vigencia, incluir/excluir, aviso, por vencer |
| 13 | Lote 248: documentos con vigencia y exención de IVU | Ficha del cliente; Impuestos; Documentos por vencer | Documento con vigencia, exención atada al certificado, temporada, avisos |
| 14 | Lote 249: modificaciones de órdenes de venta | Ventas → Modificar orden | Por etapa, reversa mínima, empaque, adición, segunda aprobación, IVU manual |
| | **PARTE 3 — Integración** | | |
| 15 | Todo encadenado, de punta a punta | Varias | Producto nuevo → compra → recibo → venta → modificación → despacho → factura → QuickBooks → análisis |
| | **PARTE 4 — Numeración (Lotes 250 a 253)** | | |
| 16 | Lotes 250 a 253: numeración de los documentos de la compañía | Sistema → Ajustes de la compañía → «Numeración» | Patrón con fecha y `{client}`, ejemplo en vivo, errores a propósito, reinicio, siguiente número solo hacia arriba (409), restablecer, números ya creados que no cambian |

---

## 1. Preparación (se hace una sola vez)

### 1.1 Ambiente, usuarios y permisos

| Necesitas | Detalle |
|---|---|
| Ambiente | `https://test.advancelogisticspr.com` (o staging). Verifica la cinta o etiqueta del ambiente: TEST o STAGING. |
| Compañía y módulos | **Advance Solutions** (la compañía real, en la copia de TEST; no se crea una compañía aparte), con estos módulos encendidos (los enciende el script de preparación): **Órdenes de venta** (`SALES_ORDERS`), **Compras** (`PURCHASING`), **Facturación** (`BILLING`), **Impuestos** (`TAX`), **Catálogo** (`CATALOG`) e **Inventario por lote y serie** (`WMS_LOTSERIAL`, que da las pantallas de almacén). Para **Sistema → Plantillas** hace falta además **Integraciones** (`INTEGRATIONS`; en una base nueva solo lo enciende el administrador de la plataforma). Sin ese módulo, la plantilla de compras se crea desde el importador de Compras (libreto 11). |
| Almacén | **El almacén de Advance Solutions** (el que ya tiene la compañía; no se crea uno de prueba). El libreto supone que es el único almacén de la compañía. Está en modo «Con acomodo», pero su zona de recepción no tiene posiciones, así que **no se puede recibir con acomodo**: en **cada recibo** se elige **«Modo de recepción» = «Directo a posición»** (se escoge en el propio recibo; el almacén no se toca) y se acomoda en la posición **PISO**. La nota «Con acomodo» del libreto 3 queda solo como referencia. El script de preparación informa al terminar el código del almacén, su modo de recepción y cuántas posiciones tiene: anótalo. |
| Impuestos | Tasa de IVU por omisión con dos componentes: **estatal 10.5 %** y **municipal 1 %** (total 11.5 %). Los cálculos de este libreto suponen esos números; si los tuyos son otros, recalcula con la fórmula que se da en cada paso. Contabilidad → Impuestos → «Tasas». |
| Facturación | La base «Cuándo se factura el producto vendido» debe estar en **«Al despachar (recoger)»** (valor por omisión). Contabilidad → Facturación → «Ajustes». |
| Contraseñas y PIN | Los nueve usuarios de prueba usan **la misma contraseña genérica**: `Prueba-Teikem-2026!` (solo de los usuarios `PRUEBA`, que solo existen en TEST o en copias de desarrollo; el script la restablece cada vez que se corre). Es la única contraseña anotada en este libreto: **las contraseñas reales y los PIN nunca se anotan**. Donde un paso dice «tu contraseña», es esta. La primera vez que entra cada usuario, el sistema pide aceptar la política de privacidad y los términos de uso: acéptalos para seguir. |

**Usuarios de prueba.** Ya están creados por el script `scripts/pruebas/preparar-datos-libreto.sql` (anexo H.0); **son los únicos usuarios con los que se hacen estas pruebas: no se crean a mano ni se usan usuarios reales.** Todos son de Advance Solutions y entran con la contraseña genérica de arriba. **Segundo paso (MFA):** en TEST y staging (expuestos a internet) la compañía lo exige: la primera vez que entra cada usuario, el sistema le muestra el código QR para configurarlo en su aplicación autenticadora, y desde ahí entra con contraseña + código (lo deja así `scripts/pruebas/mfa-reiniciar.sql`, que se corre en ese ambiente después de restaurar la base). En desarrollo local, con `scripts/pruebas/mfa-apagar.sql`, se entra solo con la contraseña. Una misma persona puede llevar dos o más:

| Usuario | Entra con el correo | Rol base | Permisos que se usan en este libreto (códigos exactos) |
|---|---|---|---|
| **Administrador** | `teikem+prueba-admin@cerevelo.com` | Administrador de la compañía (TenantAdmin) | Todos. Incluye `inventory.manage`, `tax.manage`, `purchasing.manage`, `purchasing.receive`, `purchasing.quickbooks`, `warehouse.receive`, `warehouse.pick`, `warehouse.reopen-pack`, `orders.create`, `billing.view`, `billing.generate`, `billing.approve`, `billing.export`, `sales.quickbooks.view`, `sales.quickbooks.export`, `sales.quickbooks.mark`, `sales.analysis.view`, `sales.analysis.manage`, `sales.pricelist`, `sales.chain`, `sales.modify`, `sales.modify.approve`, `sales.tax`, `notifications.manage`, `jobs.manage`, `admin.tenant`, `clients.update`. |
| **Supervisor de ventas** | `teikem+prueba-supervisor@cerevelo.com` | Supervisor de ventas | `sales.view`, `sales.create`, `sales.pricelist`, `sales.chain`, `sales.analysis.view`, `sales.analysis.manage`, `sales.modify`, `sales.tax`, `sales.modify.approve`, `clients.read`. |
| **Ventas 1** | `teikem+prueba-ventas1@cerevelo.com` | Ventas, **más** permiso extra `sales.price` | `sales.view`, `sales.create`, `clients.read`, `sales.price`. |
| **Ventas 2** | `teikem+prueba-ventas2@cerevelo.com` | Ventas, sin extras | `sales.view`, `sales.create`, `clients.read`. **No** tiene `sales.price`. |
| **Oficina** | `teikem+prueba-oficina@cerevelo.com` | Oficina de ventas | `sales.view`, `sales.modify`, `sales.analysis.view`, `sales.quickbooks.view`, `sales.quickbooks.export`, `sales.quickbooks.mark`, `clients.read`. **No** tiene `sales.tax`, `sales.modify.approve`, `warehouse.reopen-pack` ni `billing.approve`. |
| **Almacén** | `teikem+prueba-almacen@cerevelo.com` | Operador de almacén | `inventory.view`, `products.view`, `receipts.view`, `pickbatches.view`, `kardex.view`, `warehouse.receive`, `warehouse.pick`, `warehouse.issue`, `sales.view`. **No** tiene `purchasing.receive`, `orders.create` ni `warehouse.reopen-pack`. |
| **Consulta** | `teikem+prueba-consulta@cerevelo.com` | Rol de prueba «solo ver» | `products.view`, `inventory.view`, `receipts.view`, `pickbatches.view`, `kardex.view`, `sales.view`, `clients.read`, `purchasing.view`, `billing.view`, `sales.analysis.view`. Ningún permiso de escribir. |
| **Editor de clientes** | `teikem+prueba-editor-clientes@cerevelo.com` | Rol de prueba | `clients.read`, `clients.update`, `sales.view`. **No** tiene `tax.manage`. |
| **Solo avisos** (opcional) | `teikem+prueba-solo-avisos@cerevelo.com` | Rol de prueba | `notifications.manage`. **No** tiene `sales.view`. |

Los permisos de **entrar y ver** cada pantalla (`products.view`, `receipts.view`, `pickbatches.view`, `kardex.view`…) se dan solos a quien puede editar en esa pantalla. Si un usuario no ve una pantalla que debería ver, revisa sus permisos en **Sistema → Roles y usuarios** y anótalo.

La tabla completa de los datos que el script deja preparados antes de probar (clientes `PRUEBA-*`, usuarios, roles y permisos) y los archivos de prueba está en el **anexo H**; cómo se corre el script, en **H.0**.

### 1.2 Revisión de usuarios y permisos (hazla antes del libreto 1)

| # | Qué haces | Resultado esperado | ✔/✘ |
|---|---|---|---|
| P.1 | **[Administrador]** Entra con `teikem+prueba-admin@cerevelo.com` y abre **Sistema → Roles y usuarios**. | Entra (en TEST y staging, tras configurar el segundo paso la primera vez; en desarrollo, solo con la contraseña). **Ya existen** (no se crean) los nueve usuarios `teikem+prueba-…` de la tabla 1.1, con nombre «PRUEBA …», y los roles de la tabla, incluidos «PRUEBA Consulta», «PRUEBA Editor de clientes» y «PRUEBA Solo avisos». Si falta alguno, **no lo crees a mano**: pide que se corra el script (anexo H.0) y anótalo. | |
| P.2 | **[Administrador]** Comprueba cada usuario de prueba: compara su rol y sus permisos extra con la tabla H.3. | Coinciden con la tabla (rol y columna «Permisos extra»). Los roles pueden traer permisos extra que la tabla H.3 no lista (por ejemplo, Supervisor: `clients.update`, `sales.approve_client`; Oficina: `sales.create`, `billing.view`, `billing.consignment.pay`; Almacén: `inventory.manage`, `warehouse.manage` y otros de bodega; Ventas: `sales.cancel`, `sales.return`, `inventory.view`, `clients.create_basic`): no es un error, siempre que **ninguno tenga nada de la columna «Lo que NO debe tener»**. Si a alguno le falta o le sobra un permiso (por ejemplo `tax.manage` en **Editor de clientes**), **no lo corrijas a mano**: anótalo en el anexo C como hallazgo y pide que se vuelva a correr el script, que deja el rol y los permisos extra como dice la tabla. | |
| P.3 | **[Consulta]** Entra y abre Almacén, Contabilidad y Análisis. | Ve las pantallas pero ningún botón de crear, importar, recibir ni aprobar (se comprueba en cada libreto). | |
| P.4 | **[Administrador]** Contabilidad → Impuestos → «Tasas». | La tasa vigente por omisión tiene estatal 10.5 % y municipal 1 %. Si no, anota los valores reales. | |
| P.5 | **[Administrador]** Contabilidad → Facturación → «Ajustes». | «Cuándo se factura el producto vendido» dice «Al despachar (recoger)». | |
| P.6 | **[Administrador]** Sistema → Reglas de aviso. | No hay ninguna regla de correo activa de ventas (el libreto 8 la crea). Si hay una, apágala y anótalo. | |

### 1.3 Datos que ya deja listos el script

Todo lleva el prefijo **PRUEBA-** y **ya viene creado** por el script `scripts/pruebas/preparar-datos-libreto.sql` (anexo H.0): no se crea nada de esto a mano. Solo verifica que exista (los productos son la excepción: los crea el libreto 1).

| Dato | Detalle |
|---|---|
| **Proveedores** | Ya creados por el script: **PRUEBA-PROVEEDOR 1** y **PRUEBA-PROVEEDOR 2**, activos. El nombre debe ser idéntico al de los archivos de compras. (Almacén → «Proveedores».) |
| **Clientes** | Ya creados por el script; se ven en Listas → Clientes y contratos. Todos activos, **con forma de pago a crédito de 30 días**, sin direcciones ni teléfonos reales: **PRUEBA-FARM 1** (cliente principal de las pruebas; con un contacto `PRUEBA Contacto` con correo `teikem+cliente-prueba-farm-1@cerevelo.com`), **PRUEBA-FARM 2**, **PRUEBA-FARM 3**, **PRUEBA-FARMACIA 4** (se parece a los anteriores a propósito), **PRUEBA-OTRA 1**, **PRUEBA-SIN CADENA 1** (sin correo, sin contactos con correo) y **PRUEBA-INT 1** (solo para el libreto 15). Ninguno tiene cadena, ruta ni exención al empezar. |
| **Productos** | **Ninguno**: los crea el libreto 1 (`PRUEBA-A`, `PRUEBA-B`, `PRUEBA-C`, `PRUEBA-NUEVO`; en el libreto 13 también `PRUEBA-TEMPORADA`; en el 15, `PRUEBA-INT-1`). Una categoría de producto cualquiera debe existir (por ejemplo BOXES). |
| **Archivos de prueba** | Ya están hechos en la carpeta **`docs/pruebas/datos-libreto/`** del repositorio (cópialos a tu equipo). Todos son inventados y llevan el prefijo PRUEBA: `foto-PRUEBA.png` (imagen PNG de 480 × 360 con la palabra PRUEBA); `compras-quickbooks-PRUEBA.csv` (libreto 2); `compras-plantilla-PRUEBA.csv` (libreto 11); `compras-integracion-PRUEBA.csv` (libreto 15); `historial-ventas-PRUEBA.csv` (libreto 7); `cert-estatal-PRUEBA.pdf`, `cert-municipal-PRUEBA.pdf` y `cert-total-PRUEBA.pdf` (PDF de una página que dice «PRUEBA»); `autorizacion-cliente-PRUEBA.png` (captura inventada de un correo, 900 × 520). Su contenido exacto está descrito donde se usa y en la tabla del final («Datos que hay que preparar antes de probar»). |

> **El archivo de QuickBooks de compras** (`docs/pruebas/datos-libreto/compras-quickbooks-PRUEBA.csv`) tiene el formato real que baja QuickBooks Desktop en el reporte de compras (CSV con comillas, primera columna sin nombre, columnas `Type`, `Date`, `Num`, `Source Name`, `Memo`, `Name`, `Item`, `Qty`, `Cost Price`, `Amount` y las demás del reporte, con un renglón de encabezado por proveedor y un renglón «Total …» al cerrar cada uno). Está validado contra el importador de Teikem (ver «Datos que hay que preparar antes de probar»). Contiene **tres facturas de compra (Type = Bill)**, todas con fecha **11/30/2026** (la fecha solo sale en la columna «Fecha» de la orden; no hay que cambiarla):
> - **PRUEBA-OC-001**, proveedor PRUEBA-PROVEEDOR 1: `PRUEBA-A` × 100 a 2.00 y `PRUEBA-B` × 50 a 3.00 (total 350.00).
> - **PRUEBA-OC-003**, proveedor PRUEBA-PROVEEDOR 1: `PRUEBA-NOEXISTE` × 5 a 1.00. Ese producto **no existe a propósito**: es la orden que debe salir bloqueada.
> - **PRUEBA-OC-002**, proveedor PRUEBA-PROVEEDOR 2: `PRUEBA-C` × 200 a 1.00 y `PRUEBA-NUEVO` × 40 a 0.50 (total 220.00).
>
> En el archivo, las dos de PROVEEDOR 1 van primero y la de PROVEEDOR 2 al final, así que en la tabla de «Revisar» salen en el orden OC-001, OC-003, OC-002 (los PO-##### se asignan a OC-001 y OC-002, en ese orden).
>
> En QuickBooks el ítem viene escrito `SKU (Descripción)`; Teikem toma solo el SKU. No uses el CSV recortado del video: trae nombres y montos de la empresa.

### 1.4 Productos de la prueba (los crea el libreto 1)

| Letra | SKU | Nombre | Costo de compra | Precio de venta | Punto de reorden |
|---|---|---|---|---|---|
| **PA** | `PRUEBA-A` | PRUEBA PRODUCTO A | 2.00 | 5.00 | 10 |
| **PB** | `PRUEBA-B` | PRUEBA PRODUCTO B | 3.00 | 8.00 | 10 |
| **PC** | `PRUEBA-C` | PRUEBA PRODUCTO C | 1.00 | 3.00 | 10 |
| **PN** | `PRUEBA-NUEVO` | PRUEBA CAJA NUEVA (con foto) | 0.50 | 1.50 | 5 |
| **KIT** | `PRUEBA-KIT1` | PRUEBA KIT A+B (kit de oferta: 2 × `PRUEBA-A` + 1 × `PRUEBA-B`, precio de oferta 12.00) | — | 12.00 | — |

### 1.5 Preparar la lista de "Lo que ves antes" (hoja de contadores)

Antes del libreto 1, **[Administrador]** abre Almacén → Productos e inventario y anota:

| Contador | Antes (lo que ves) |
|---|---|
| «SKUs activos» | ____ |
| «Unidades totales» | ____ |
| «Bajo mínimo» | ____ |

### 1.6 Hoja de seguimiento

Los números de documento que vayan saliendo se anotan en el **anexo D** (tabla por letra: V1, Q1, T1…). Tenla abierta mientras pruebas.

---

# PARTE 1 — El proceso de Advance Solutions de punta a punta

## Libreto 1 — Productos e inventario

**Objetivo:** ver la lista con sus indicadores, buscar, editar un producto, dar de alta productos nuevos desde cero (con foto, costo y precio) y crear un kit de oferta.
**Pantalla:** menú **Almacén → Productos e inventario**.
**Quién:** [Administrador] (tiene `inventory.manage`; para el campo «Impuesto» editable, `tax.manage`). [Consulta] para el caso de permisos.

| # | Quién y qué hace | Con qué datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 1.1 | **[Administrador]** Abre **Almacén → Productos e inventario**. | — | Título «Productos e inventario». Pestaña «Productos» activa (hay también «Categorías», «Daños» y «Valor del inventario» según permisos). Arriba, los indicadores «SKUs activos», «Unidades totales», «Bajo mínimo», «No disponibles» y «Con número de serie». La tabla tiene columnas SKU, Producto, Categoría, Marca, Dueño, Disponible, Reservado, Total, Rastreo y Estatus. | |
| 1.2 | **[Administrador]** Compara los indicadores con la hoja 1.5. | — | Los números son los que anotaste. Los números grandes salen con separador de miles (por ejemplo 69.900). | |
| 1.3 | **[Administrador]** Pulsa el indicador **«Bajo mínimo»**. | — | La tabla se reduce a los productos bajo su punto de reorden. Otro clic en el mismo indicador quita el filtro. | |
| 1.4 | **[Administrador]** Lee el balance de una fila que tenga «Reservado». | — | **Disponible = Total − Reservado.** Un reservado en 0 se ve como «—». | |
| 1.5 | **[Administrador]** Busca: abre el filtro **«SKU o nombre»** (es un desplegable con buscador), escribe parte del nombre de un producto y elígelo. | Cualquier producto existente | La tabla queda con ese producto. Pulsa **«Limpiar»** y vuelve la lista completa. | |
| 1.6 | **[Administrador]** Abre un producto existente con un clic en su fila (no sobre la miniatura de la foto). | Un producto con movimientos | Ventana «Editar producto» con los bloques Foto, Identificación, Inventario, Precios y otros. El SKU está en gris (no se cambia). Si el producto tiene movimientos, avisa: «Unidad, rastreo y dueño no se pueden cambiar: el producto ya tiene movimientos.» | |
| 1.7 | **[Administrador]** Abre «Dónde está (existencia por posición)». | — | Tabla con Posición, Lote, En mano, Reservado, Disponible y Total; o «Sin existencia en ninguna posición.» si no hay. | |
| 1.8 | **[Administrador]** Edita el **«Punto de reorden»** (súbelo en 1) y pulsa **«Guardar»**. | Punto de reorden + 1 | Aviso «Producto actualizado.» El modal se cierra. Vuelve a abrirlo, devuelve el valor original y guarda. | |
| 1.9 | **[Administrador]** Pulsa **«Nuevo producto»**. | — | Ventana «Nuevo producto». El bloque Foto dice «Guarde el producto para ponerle foto.» «Unidad» viene en «Unidad», «Rastreo» en «Ninguno» e «Impuesto» en «Gravable». | |
| 1.10 | **[Administrador]** Pulsa **«Guardar»** con todo vacío. | — | Mensajes (la pantalla, sin llamada): «El SKU es obligatorio.» y «El nombre del producto es obligatorio.» No se guarda. | |
| 1.11 | **[Administrador]** Escribe un SKU con espacio. | `PRUEBA A` | «El SKU no admite espacios ni caracteres de control.» (la pantalla, sin llamada). | |
| 1.12 | **[Administrador]** Crea **PA**: SKU `PRUEBA-A`, nombre `PRUEBA PRODUCTO A`, categoría la que haya, marca `PRUEBA`, punto de reorden 10, «Costo de compra» 2.00, «Precio de venta» 5.00, «Impuesto» «Gravable». **«Guardar»**. | Ver tabla 1.4 | Aviso «Producto creado.» | |
| 1.13 | **[Administrador]** Crea **PB** (`PRUEBA-B`, 3.00 / 8.00, reorden 10) y **PC** (`PRUEBA-C`, 1.00 / 3.00, reorden 10) igual que PA. | Ver tabla 1.4 | «Producto creado.» dos veces. | |
| 1.14 | **[Administrador]** Crea **PN desde cero**: «Nuevo producto» → SKU `PRUEBA-NUEVO`, nombre `PRUEBA CAJA NUEVA`, marca `PRUEBA`, punto de reorden 5, «Costo de compra» 0.50, «Precio de venta» 1.50. **«Guardar»**. | Ver tabla 1.4 | «Producto creado.» | |
| 1.15 | **[Administrador]** Negativo: pulsa «Nuevo producto», escribe un SKU que ya existe y un nombre cualquiera, y guarda. | SKU `PRUEBA-A`, nombre `OTRO` | Mensaje «Ya existe un producto con ese SKU para ese dueño.» **(HTTP 409)**. Cierra la ventana sin guardar. | |
| 1.16 | **[Administrador]** Foto: abre `PRUEBA-NUEVO` (clic en su fila). El bloque Foto dice «Sin foto». Pulsa **«Poner foto»** y elige `foto-PRUEBA.png`. | `foto-PRUEBA.png` | Aviso «Foto guardada.» y se ve la foto en el bloque. La ayuda dice que sirve JPG, PNG o WEBP y que se reduce a 1200 px. | |
| 1.17 | **[Administrador]** Negativo de foto: pulsa «Cambiar foto» y elige un archivo que no es imagen. | `cert-estatal-PRUEBA.pdf` | «La foto debe ser una imagen JPG, PNG o WEBP.» (la pantalla, sin llamada). La foto anterior sigue. Cierra el modal. | |
| 1.18 | **[Administrador]** Busca `PRUEBA-NUEVO` en la lista (como en 1.5). | — | Fila con miniatura de foto (pequeña, de unos 24 px); un clic **sobre la miniatura** la amplía («Ampliar la foto de …»); ciérrala. Disponible 0, Reservado «—», Total 0, Rastreo «Ninguno». | |
| 1.19 | **[Administrador]** Mira los indicadores. | — | «SKUs activos» = antes + 4. «Bajo mínimo» = antes + 4 (los cuatro productos nuevos tienen reorden y cero existencia). «Unidades totales» no cambia. | |
| 1.20 | **[Administrador]** **Kit de oferta** (si la compañía vende kits): **Contabilidad → Precios y ofertas → «Nueva oferta»**. Nombre `PRUEBA-OFERTA KIT`, «Vale desde» hoy, sin «Hasta», casilla «Aplica a todos los clientes» marcada. **«Crear oferta»**. | Ver datos | Aviso «Oferta creada: ya vale según sus fechas. Agregue su foto y sus renglones.» | |
| 1.21 | **[Administrador]** En los renglones de la oferta elige la manera **«Crear un kit nuevo»**: SKU del kit `PRUEBA-KIT1`, nombre `PRUEBA KIT A+B`, «Precio de oferta del kit» 12.00, «Piezas del kit»: `PRUEBA-A` × 2 y `PRUEBA-B` × 1 («Agregar pieza»). **«Crear kit»**. | Ver datos | La ventana muestra «Suma de las piezas a su precio de venta» 18.00 y «Ahorro para el cliente» 6.00. Al crear: «Kit PRUEBA-KIT1 creado, guardado en la biblioteca y agregado a la oferta.» (la frase empieza igual con el SKU). | |
| 1.22 | **[Administrador]** Vuelve a Productos e inventario y busca `PRUEBA-KIT1`. | — | **No aparece**: un kit de oferta no se lista como producto con existencia propia (se arma al pedir). | |
| 1.23 | **[Consulta]** Entra a Productos e inventario. | — | Ve la lista y los indicadores, pero **no** ve el botón «Nuevo producto» ni puede guardar cambios en un producto. | |
| 1.24 | **[Todos los pasos nuevos]** Revisa idioma, tema y ancho: cambia el selector «Idioma» a English y vuelve; cambia «Tema» a oscuro y vuelve; ancho 360 px. | — | Los textos cambian de idioma sin recargar; el tema oscuro se ve legible (texto sobre fondo con contraste); a 360 px no hay scroll horizontal de página. | |

---

## Libreto 2 — Compras: importar de QuickBooks

**Objetivo:** importar un archivo de compras de QuickBooks (revisar antes, importar solo lo bueno), ver las órdenes creadas y entender por qué una sale bloqueada.
**Pantalla:** **Contabilidad → Compras** (título «Órdenes de compra»).
**Quién:** [Administrador] (`purchasing.manage`). [Consulta] para permisos.
**Datos:** `compras-quickbooks-PRUEBA.csv` (ver 1.3). Los productos `PRUEBA-A`, `PRUEBA-B`, `PRUEBA-C` y `PRUEBA-NUEVO` ya existen (libreto 1); `PRUEBA-NOEXISTE` no.

| # | Quién y qué hace | Con qué datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 2.1 | **[Administrador]** Abre **Contabilidad → Compras**. | — | Título «Órdenes de compra». Botones «Importar» y «Nueva orden de compra». Columnas Número, Proveedor, Almacén, Estatus, Fecha esperada, Asignado a y Fecha (y, desde el Lote 246, «Origen» y «QuickBooks»). Anota cuántas órdenes hay. | |
| 2.2 | **[Administrador]** Pulsa **«Importar»**. | — | Ventana «Importar órdenes de compra» con el texto de ayuda: «Una orden de compra dice que se compró; no mueve el inventario (eso lo hace el recibo). «Revisar» no guarda nada. …». El «Origen del archivo» ya viene en **«QuickBooks»**. | |
| 2.3 | **[Administrador]** Abre «Origen del archivo» para ver las opciones (sin cambiarlas). | — | Hay tres: «QuickBooks», «Archivo genérico (CSV o Excel)» y «Plantilla (la del usuario)». Deja «QuickBooks». | |
| 2.4 | **[Administrador]** Elige **«Estatus de las órdenes importadas»**. | «Completada (enviada, lista para recibir)» | Debajo dice: «Completada no recibe nada: solo marca la orden como enviada para que después se reciba contra ella.» | |
| 2.5 | **[Administrador]** Si pide «Almacén», elige **el almacén de Advance Solutions** (el único de la lista). | — | Queda elegido. | |
| 2.6 | **[Administrador]** Pulsa **«Elegir archivo»** y escoge el archivo. | `compras-quickbooks-PRUEBA.csv` | El botón pasa a «Cambiar archivo» y aparece el nombre del archivo al lado. | |
| 2.7 | **[Administrador]** Negativo: antes del 2.8, abre la ventana otra vez sin archivo y mira **«Revisar»**. | Sin archivo | El botón **«Revisar» está apagado** (no se puede pulsar y no sale ningún error en pantalla). «Importar» también está apagado. El mensaje «Elija el archivo a importar.» **(HTTP 400)** solo lo da el servidor si se llama al API sin archivo ([Equipo técnico]). Vuelve a elegir el archivo. | |
| 2.8 | **[Administrador]** Pulsa **«Revisar»**. | — | **No se guarda nada.** Resumen: «3 órdenes en el archivo: 2 listas, 1 bloqueadas, 0 ya importadas, 0 omitidas.» Tabla con Proveedor, Número, Fecha, Líneas, Estado y Detalle. Dos filas con el chip **«Lista»** y una con **«Bloqueada»**. El botón del pie dice «Importar 2». | |
| 2.9 | **[Administrador]** Lee la fila bloqueada. | PRUEBA-OC-003 | En «Detalle», en rojo: «Falta el producto PRUEBA-NOEXISTE: dé de alta el producto con ese SKU y vuelva a importar.» Arriba, una nota roja que dice «1 órdenes NO se importan: les falta un producto o un proveedor, o el archivo trae un dato ilegible o costos distintos para el mismo producto. …» y el botón «Descargar lo que falta». | |
| 2.10 | **[Administrador]** Pulsa **«Descargar lo que falta»**. | — | Se baja un archivo que lista lo que falta (el producto `PRUEBA-NOEXISTE`). Ábrelo y confirma que lo nombra. | |
| 2.11 | **[Administrador]** Pulsa **«Importar 2»**. | — | Aviso «2 órdenes de compra importadas.» Resumen: «Se crearon 2 órdenes. Bloqueadas: 1. Ya importadas: 0. Omitidas: 0.» Las dos filas buenas pasan a «Creada» y su columna «Número» muestra el **PO-#####** asignado. **Anótalos como Q1 (OC-001) y Q2 (OC-002).** La bloqueada sigue «Bloqueada». En el pie solo queda «Cerrar». | |
| 2.12 | **[Administrador]** Pulsa **«Cerrar»** (el del pie de la ventana). | — | La lista se refresca sola con 2 órdenes más que en 2.1. Cada una con el chip de estatus **«Enviada»** y su proveedor. | |
| 2.13 | **[Administrador]** Abre Q1 (clic en su fila). | — | Título «PO-… · PRUEBA-PROVEEDOR 1» y el chip «Enviada». Pestaña «Líneas»: Proveedor, Almacén, «Fecha esperada», «Notas» (dice «Importada de QuickBooks PRUEBA-OC-001.» y una marca entre corchetes que empieza con `[QB:`) y dos líneas: `PRUEBA-A` cantidad 100, costo unitario 2.00; `PRUEBA-B` cantidad 50, costo unitario 3.00. Todo está en solo lectura: no hay «Guardar» ni «Agregar línea». | |
| 2.14 | **[Administrador]** Abre la pestaña **«Faltantes»**. | — | «No hay faltantes en esta orden de compra.» | |
| 2.15 | **[Administrador]** Vuelve a la lista y repite 2.2 a 2.8 con **el mismo archivo** (sin pulsar «Importar»). | El mismo archivo | Resumen: «3 órdenes en el archivo: 0 listas, 1 bloqueadas, 2 ya importadas, 0 omitidas.» Las dos filas dicen «Ya importada» y el detalle: «Ya se importó antes (orden de compra PO-…); no se vuelve a crear.» El botón dice «Importar 0» y está apagado. Cierra la ventana con «Cancelar». **No duplica.** | |
| 2.16 | **[Consulta]** Entra a Contabilidad → Compras. | — | Ve las órdenes; **no** ve «Importar» ni «Nueva orden de compra» (solo salen con `purchasing.manage`). | |
| 2.17 | **[Todos los pasos nuevos]** Revisa idioma, tema y ancho (ver 0, punto 9) en la lista y en la ventana de importar. | — | Sin textos sin traducir (por ejemplo claves tipo `poImport.…`), contraste legible en oscuro y sin scroll horizontal a 360 px. | |

---

## Libreto 3 — Recibo (contra la orden de compra)

**Objetivo:** recibir las dos órdenes de compra de QuickBooks (Q1 y Q2) y comprobar que sube el inventario.
**Pantalla:** **Almacén → Recibo** (`/warehouse/receipts`).
**Quién:** [Administrador] (`warehouse.receive` y `purchasing.receive`). [Almacén] y [Consulta] para permisos.
**Datos:** Q1 (`PRUEBA-A` 100 y `PRUEBA-B` 50) y Q2 (`PRUEBA-C` 200 y `PRUEBA-NUEVO` 40).
**Referencia (solo si algún día el almacén tuviera posiciones en su zona de recepción y se recibiera «Con acomodo»; el almacén de Advance Solutions **no** las tiene, así que en estas pruebas siempre se elige «Directo a posición», ver 3.4):** no existe «Usar posiciones sugeridas»; el recibo, al confirmarse, crea tareas de acomodo («Iniciar todas» y «Completar todas», como en el libreto de almacén) y su estatus final es «Acomodado» solo al cerrar la última tarea.

| # | Quién y qué hace | Con qué datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 3.1 | **[Administrador]** Anota «Unidades totales» de Productos e inventario (hoja 1.5 más lo que cambió). Luego abre **Almacén → Recibo**. | — | Título «Recibo», botones «Nuevo recibo» y «Recibir juntos», y las pestañas «Recibos», «Acomodo pendiente» y «Cargas». A la derecha: «Selecciona un recibo de la lista». | |
| 3.2 | **[Administrador]** Pulsa **«Nuevo recibo»**. | — | Ventana «Nuevo recibo» con Origen, Almacén, Modo de recepción, Transporte y Referencia. | |
| 3.3 | **[Administrador]** En **Origen** elige **«Contra orden de compra»**. | — | Aparece el campo «Orden de compra», apagado, con la ayuda «Elija primero el almacén.» (Si la opción «Contra orden de compra» no existe, falta `purchasing.receive` o el módulo Compras.) | |
| 3.4 | **[Administrador]** Elige el **Almacén** de Advance Solutions (el único de la lista) y, en **«Modo de recepción»**, elige **«Directo a posición»** (se escoge en el propio recibo; el almacén no se toca). | Almacén de Advance Solutions; Modo de recepción «Directo a posición» | «Modo de recepción» dice «Directo a posición» y **no** aparece «Posición de recepción». (El almacén de Advance Solutions está en «Con acomodo», pero su zona de recepción no tiene posiciones, así que **no se puede recibir con acomodo**: en cada recibo de este libreto, y en el 15.9, se elige «Directo a posición». La nota de arriba sobre «Con acomodo» queda solo como referencia.) El campo «Orden de compra» se enciende. | |
| 3.5 | **[Administrador]** Elige la **Orden de compra** de Q1 y escribe la Referencia. | `PO-… · PRUEBA-PROVEEDOR 1`; Referencia `PRUEBA-OC-001` | Solo salen órdenes «Enviada» o «Recibida parcial» de ese almacén. | |
| 3.6 | **[Administrador]** Pulsa **«Crear recibo»**. | — | Aviso «Recibo REC-… creado.» (anótalo como R1). En la lista, el recibo con chip **«Descargando»**. A la derecha «Detalle del recibo · REC-…», «Origen · Orden de compra: PO-…», tabla «Líneas del recibo» con SKU, Producto, Esperado, Recibido, Diferencia y Posición destino: `PRUEBA-A` esperado 100 recibido 100 diferencia 0; `PRUEBA-B` esperado 50 recibido 50 diferencia 0. Bajo cada posición vacía: «Sugerida: …». «Confirmar recibo» está apagado con «Falta la posición destino en 2 línea(s).» | |
| 3.7 | **[Administrador]** Pulsa **«Usar posiciones sugeridas»**; como los productos son nuevos y no tienen existencia, no habrá sugerencia: en cada línea escoge a mano la posición **PISO** en «Posición destino». | Posición `PISO` en cada línea | Con productos nuevos sin existencia, «Usar posiciones sugeridas» responde «0 asignadas, 2 sin sugerencia» (no propone nada; es lo que hace el sistema). Tras escoger **PISO** en cada línea, cada una muestra su posición en «Posición destino» y «Confirmar recibo» se enciende. | |
| 3.8 | **[Administrador]** Pulsa **«Confirmar recibo»**. | — | Diálogo «Confirmar recibo»: «Se confirma el recibo REC-… completo: cada línea entra a su posición destino, sin tareas de acomodo. Ya no se podrá modificar.» | |
| 3.9 | **[Administrador]** Confirma en el diálogo. | — | Aviso «Recibo REC-… confirmado.» El chip pasa a **«Acomodado»** y aparece «Confirmado» con fecha y hora. La tabla queda de solo lectura y gana la columna **«Costo unitario»** (al pasar el cursor: «Costo de la orden de compra»). «Confirmar recibo» queda apagado y dice «El recibo ya está confirmado.» (texto del botón en pantalla). No hay panel «Tareas de acomodo». | |
| 3.10 | **[Administrador]** Repite 3.2 a 3.9 para **Q2** (Referencia `PRUEBA-OC-002`). | `PRUEBA-C` 200, `PRUEBA-NUEVO` 40 | Q1 **ya no aparece** en el desplegable de «Orden de compra». «Recibo REC-… creado.» (R2); «Falta la posición destino en 2 línea(s).»; «Usar posiciones sugeridas» no asigna nada («0 asignadas, 2 sin sugerencia»): escoge **PISO** a mano en cada línea; «Recibo REC-… confirmado.» | |
| 3.11 | **[Administrador]** Abre **Contabilidad → Compras**. | — | Q1 y Q2 con el chip **«Recibida»**. | |
| 3.12 | **[Administrador]** Abre **Almacén → Productos e inventario**. | — | «Unidades totales» subió **390** (100 + 50 + 200 + 40). `PRUEBA-A` Disponible 100 Total 100; `PRUEBA-B` 50; `PRUEBA-C` 200; `PRUEBA-NUEVO` 40. «Bajo mínimo» volvió al valor de antes de crear los productos (ya cumplen su reorden). | |
| 3.13 | **[Administrador]** Abre **Almacén → Kárdex de movimientos** y busca `PRUEBA-A`. | — | Una fila de entrada por producto recibido, con la cantidad en positivo y el origen del recibo. En la columna «Tipo» el chip dice **«Recepción»** (en inglés «Receipt»). | |
| 3.14 | **[Administrador]** Negativo: abre R1 otra vez. | — | «Confirmar recibo» sigue apagado con «El recibo ya está confirmado.» (texto del botón en pantalla). Por API, volver a confirmar da **HTTP 422** «El recibo REC-… ya fue confirmado; no se puede modificar.». El recibo no se modifica. | |
| 3.15 | **[Almacén]** Pulsa «Nuevo recibo» y abre el desplegable «Origen». | — | **No** ofrece «Contra orden de compra» (el Operador de almacén no tiene `purchasing.receive`). Sí puede crear recibos de otros orígenes. | |
| 3.16 | **[Consulta]** Abre Almacén → Recibo. | — | Ve la lista y el detalle, pero **no** ve «Nuevo recibo» ni «Confirmar recibo» activo. | |
| 3.17 | **[Todos los pasos nuevos]** Revisa idioma, tema y ancho en Recibo (lista, modal y detalle). | — | Sin textos sin traducir, contraste legible, sin scroll horizontal a 360 px. | |

---

## Libreto 4 — Venta con el asistente

**Objetivo:** hacer un pedido de punta a punta con el asistente de cuatro pasos: cliente, productos (el kit de oferta y un producto suelto), retiro, firma y contraseña.
**Pantalla:** **Contabilidad → Ventas** (el título de la pantalla es «Órdenes de venta»).
**Quién:** [Ventas 1] (`sales.create`, `clients.read`). [Consulta] para permisos.
**Datos:** cliente `PRUEBA-FARM 1`; kit `PRUEBA-KIT1` (1 unidad); `PRUEBA-C` × 10. Precios: kit 12.00 (precio de oferta); `PRUEBA-C` 3.00 (precio de venta). Subtotal esperado: **12.00 + 30.00 = 42.00**.

| # | Quién y qué hace | Con qué datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 4.1 | **[Ventas 1]** Abre **Contabilidad → Ventas**. | — | Título «Órdenes de venta». Pestañas «Órdenes», «Backorders», «Devoluciones» y «QuickBooks» (esta última solo con permisos de QuickBooks). Arriba a la derecha el botón **«Nueva orden»** y, al lado, un botón pequeño **«Con asistente»** (o «Con formulario», según el modo que tengas guardado). | |
| 4.2 | **[Ventas 1]** Abre el asistente: pulsa **«Con asistente»** (o «Nueva orden» si ya estás en ese modo). | — | Título «Nuevo pedido» y «Paso 1 de 4: Cliente». Buscador «Buscar cliente» con ayuda «Número, nombre o teléfono». Arriba, «Cambiar al formulario completo» y «Salir a Órdenes de venta». | |
| 4.3 | **[Ventas 1]** Escribe el nombre del cliente y escógelo en la lista «Clientes encontrados». | `PRUEBA-FARM 1` | Aparece un recuadro con el nombre, «Núm. {código}» y el botón «Cambiar cliente». | |
| 4.4 | **[Ventas 1]** Mira (sin cambiar) «Datos del pedido». | — | «Forma de pago» dice «Crédito» y «Término del crédito» dice «30 días» (los del cliente). | |
| 4.5 | **[Ventas 1]** Pulsa **«Siguiente»**. | — | «Paso 2 de 4: Productos». Debajo del título: «Borrador OV-…: se guarda en cada paso.» (anota el número). Aparece el botón rojo «Borrar orden». | |
| 4.6 | **[Ventas 1]** Ve a la pestaña de marca donde está el kit: normalmente **«Sin marca»** (un kit creado desde la pantalla no tiene marca). | — | Sale el bloque «Ofertas» con la tarjeta del kit: chip «Oferta», nombre «PRUEBA KIT A+B», SKU `PRUEBA-KIT1`, el nombre de la oferta, «Sin fecha de fin» y el precio 12.00. Debajo, «Todos los productos…» y el buscador «Buscar por SKU o nombre». | |
| 4.7 | **[Ventas 1]** Lee el disponible del kit. | — | «Se pueden armar: 50» (el menor de 100 ÷ 2 y 50 ÷ 1). Sus piezas muestran «× 2» y «× 1», «… disp.» y la que limita dice «Limita». | |
| 4.8 | **[Ventas 1]** Pulsa el botón **«+»** del kit («Agregar uno de PRUEBA KIT A+B»). | — | La casilla «Cantidad de PRUEBA-KIT1» queda en 1; la tarjeta se marca; el carrito dice «Carrito: 1 producto(s), 1 unidad(es)» con el subtotal. | |
| 4.9 | **[Ventas 1]** Ve a la pestaña de marca **«PRUEBA»** y escribe en «Cantidad de PRUEBA-C». | `10` | El renglón se resalta. El carrito dice «Carrito: 2 producto(s), 11 unidad(es)». | |
| 4.10 | **[Ventas 1]** Provoca un backorder (negativo suave): cambia la cantidad de `PRUEBA-C` a 500. | `500` | El renglón se pone en rojo con el distintivo «Backorder: 300» y el texto «Solo hay 200 disponibles en {almacén}; 300 quedan en backorder.» **No bloquea.** Regresa la cantidad a **10**. | |
| 4.11 | **[Ventas 1]** Abre el carrito (**«Toque para ver y corregir las líneas»**). | — | Dos líneas con cantidad e importe y «Quitar». El kit trae el chip «Kit», la leyenda «Oferta «PRUEBA-OFERTA KIT»» y sus piezas (componentes). | |
| 4.12 | **[Ventas 1]** Pulsa **«Siguiente»**. | — | «Paso 3 de 4: Entrega». Desaparece «Borrar orden». | |
| 4.13 | **[Ventas 1]** En «¿Cómo recibe el cliente el pedido?» elige **«Recogido»**. | — | «Recogido» queda marcado («El cliente lo recoge: no lleva cargo de envío.»). | |
| 4.14 | **[Ventas 1]** Lee el **«Resumen»**. | — | Subtotal **42.00**; IVU según las tasas (si todo es gravable al 11.5 %: 4.83; anota el valor real); «Cargo de envío» «Sin cargo»; Total = subtotal + IVU. Anota el total (se usa en el libreto 6). | |
| 4.15 | **[Ventas 1]** Pulsa **«Siguiente»**. | — | «Paso 4 de 4: Autorización» con el título «Autorización y envío». | |
| 4.16 | **[Ventas 1]** Escribe **«Nombre de quien autoriza»** y dibuja la **firma** en el cuadro con el ratón. | `PRUEBA Autoriza` | El trazo queda en el cuadro y dice «Firma lista. Use «Borrar firma» para repetirla.» Debajo: «La firma es opcional para este cliente.» Resumen final con Cliente, Productos y Total. | |
| 4.17 | **[Ventas 1]** Pulsa **«Enviar pedido»**. | — | Se abre la ventana **«Confirme con su contraseña»**: «Para enviar el pedido escriba la contraseña con la que entra a Teikem.» | |
| 4.18 | **[Ventas 1]** Negativo: pulsa «Enviar pedido» del diálogo **sin escribir la contraseña**. | Vacío | «Escriba su contraseña para enviar el pedido.» (la pantalla, sin llamada). | |
| 4.19 | **[Ventas 1]** Escribe tu contraseña (no uses el ojito) y pulsa **«Enviar pedido»**. | Tu contraseña | Pantalla **«Pedido enviado»** con el número `OV-…` grande (anótalo como **V1**), el Cliente, el Total y los botones «Nuevo pedido» y «Ver en Órdenes de venta». | |
| 4.20 | **[Ventas 1]** Pulsa **«Ver en Órdenes de venta»**. | — | Ventana «Orden OV-…» con el chip **«Solicitada»**, la insignia «Recogido», «Quién autoriza el pedido» con la firma, y la tabla con Pedido, Reservado, Backorder, Despachado, Precio, Impuesto e Importe. Reservado = Pedido. «Componentes de los kits»: `PRUEBA-A` 2 y `PRUEBA-B` 1 reservados. Botones «Despachar», «Cancelar orden» y «Cerrar». | |
| 4.21 | **[Administrador]** Abre Productos e inventario. | — | `PRUEBA-A` Reservado 2 (Disponible 98); `PRUEBA-B` Reservado 1 (Disponible 49); `PRUEBA-C` Reservado 10 (Disponible 190). | |
| 4.22 | **[Consulta]** Abre Contabilidad → Ventas. | — | Ve las órdenes pero **no** ve «Nueva orden» (se necesita `sales.create`). Si lo ve, anótalo. | |
| 4.23 | **[Todos los pasos nuevos]** Revisa idioma, tema y ancho en los 4 pasos del asistente. | — | Todo traducido; el carrito y las tarjetas se ven bien en oscuro y a 360 px sin scroll horizontal. | |

---

## Libreto 5 — Almacén: recolección y despacho

**Objetivo:** ver lo que hay que recolectar de la orden V1, despacharla desde la ficha del documento, y comprobar el Kárdex y el balance.
**Pantalla:** **Almacén → Recolección y empaque** (`/warehouse/pick-batches`).
**Quién:** [Almacén] (`warehouse.pick`). [Administrador] para el balance y [Consulta] para permisos.

| # | Quién y qué hace | Con qué datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 5.1 | **[Almacén]** Abre **Almacén → Recolección y empaque**. | — | Título «Recolección y empaque»; pestañas «Recolecciones» y «Reabasto»; a la izquierda el panel «Recolección»; a la derecha «Por documento», «Cargas» y «Por movimiento», con el panel «Documentos». | |
| 5.2 | **[Almacén]** En «Buscar por número o cliente…» escribe el número de V1. | `OV-…` de V1 | Una sola fila: «Orden de venta», el cliente, estatus «Solicitada», «Sacado 0 de N», una barra en 0 %, «Por sacar N», Movimientos 0 y Última recolección «—». Anota N (es la cantidad de piezas). | |
| 5.3 | **[Almacén]** Haz clic en la fila. | — | Ficha «OV-… · Orden de venta · Solicitada». Arriba: Cliente, Pedido, Sacado y «Reservado por sacar». La sección **«Lo que hay que recolectar»** con columnas Producto, Pedido, Sacado, Por sacar y «Sacar de»: el kit se muestra **por piezas**, cada una con la etiqueta «Kit PRUEBA-KIT1»; `PRUEBA-A` 2, `PRUEBA-B` 1 y `PRUEBA-C` 10. Abajo: «Recolecciones (0)» y «Todavía no tiene recolecciones.» Botones «Cerrar», «Recolectar» y «Despachar». | |
| 5.4 | **[Almacén]** Lee la nota debajo de la tabla. | — | Explica: «Despachar» saca esto contra la orden (baja el inventario de las posiciones reservadas y deja la orden despachada); «Recolectar» solo llena el formulario manual de la izquierda. **No pulses «Recolectar».** | |
| 5.5 | **[Almacén]** Pulsa **«Despachar»**. | — | Ventana «Despachar la orden OV-…» con la ayuda «Se despacha de lo que está reservado para esta orden…». Tabla Producto, Reservado y «Despachar ahora», con lo reservado ya escrito (el kit, en kits). Campo «Nota (opcional)». | |
| 5.6 | **[Almacén]** Negativo: en `PRUEBA-C` escribe una cantidad mayor a la reservada y pulsa **«Despachar»**. | `PRUEBA-C`: 11 (reservadas 10) | Mensaje «No se puede despachar más de lo reservado: PRUEBA-C tiene 10 reservadas.» **(HTTP 409)**. La pantalla **no** impide escribir más: el campo acepta el 11 y el mensaje lo da el servidor dentro de la ventana, que no se cierra. No se despacha nada. Vuelve a poner 10. | |
| 5.7 | **[Almacén]** Pulsa **«Despachar»** con las cantidades reservadas. | Las de la ventana | Aviso «Despacho EMP-… creado: el inventario salió del almacén.» (anótalo como E1). Se abre «Despacho EMP-…» con la pregunta «¿Qué sigue con lo despachado?» y las opciones «Retiro: el cliente lo recoge (listo)», «Entrega: crear la orden de transporte…» y «Decidirlo después». | |
| 5.8 | **[Almacén]** Elige **«Retiro: el cliente lo recoge (listo)»**. | — | Se cierra la ficha. La orden pasa a **«Despachada»**. | |
| 5.9 | **[Almacén]** Vuelve a la lista de documentos y busca V1. | — | «Despachada», «Sacado N de N», barra al 100 %, Movimientos 1, y la fecha en «Última recolección». Abre la ficha: «Recolecciones (1)» con EMP-…, estatus «Recolectada», quién y la cantidad. **Ya no hay** botón «Despachar» ni «Recolectar». | |
| 5.10 | **[Administrador]** Abre **Contabilidad → Ventas** → V1. | — | Chip «Despachada»; «Despachado» = «Pedido» en cada línea; tabla «Despachos de la orden» con el EMP, estatus «Despachado», Unidades, Cuándo y Entrega «—»; botón «Pedir devolución». | |
| 5.11 | **[Administrador]** Abre **Almacén → Kárdex de movimientos**. | — | Arriba (lo más reciente primero) **tres movimientos de salida** (un renglón por pieza: `PRUEBA-A`, `PRUEBA-B`, `PRUEBA-C`), tipo «Despacho», cantidad en negativo, posición de origen y «Origen» «Recolección EMP-…». Al abrir uno: «Nota» con el kit, el EMP y la OV, y «Movimientos relacionados». | |
| 5.12 | **[Administrador]** Abre Productos e inventario. | — | **Balance:** `PRUEBA-A` Total 98, Reservado «—», Disponible 98; `PRUEBA-B` Total 49; `PRUEBA-C` Total 190. «Unidades totales» bajó 13 (2 + 1 + 10) respecto de 3.12. | |
| 5.13 | **[Consulta]** Abre una ficha de Recolección y empaque de otra orden con algo reservado (o la de una orden nueva). | — | **No** ofrece «Despachar» ni «Recolectar» (se necesita `warehouse.pick`). | |
| 5.14 | **[Todos los pasos nuevos]** Revisa idioma, tema y ancho en la ficha del documento y en la ventana «Despachar la orden». | — | Todo traducido y legible; a 360 px la ventana no desborda. (La pantalla de dos paneles es de escritorio: anota cualquier desborde.) | |

---

## Libreto 6 — Facturación y QuickBooks

**Objetivo:** facturar la orden despachada (corrida de facturación), ver la pestaña QuickBooks de Ventas, exportar el archivo `.iif` y entender cómo lo importa la oficina en QuickBooks Desktop.
**Pantalla:** **Contabilidad → Facturación**, y **Contabilidad → Ventas → pestaña «QuickBooks»**.
**Quién:** [Administrador] (`billing.view`, `billing.generate`, `billing.approve`, `sales.quickbooks.*`). [Oficina] y [Consulta] para permisos.
**Regla clave:** QuickBooks recibe **facturas**, no órdenes de venta. Una orden despachada, por sí sola, **no aparece** en la pestaña QuickBooks; primero hay que facturarla.

| # | Quién y qué hace | Con qué datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 6.1 | **[Administrador]** Abre **Contabilidad → Facturación**. | — | Título «Facturación» con las pestañas «Corridas», «Facturas», «Cobros», «Notas de crédito», «Consignación» y «Ajustes». Si no hay corridas: «Todavía no hay corridas. Genere una con «Nueva corrida».» | |
| 6.2 | **[Administrador]** Abre la pestaña **«Ajustes»** y mira «Cuándo se factura el producto vendido». | — | Dice «Al despachar (recoger)» (las otras opciones son «Al entregar» y «Cuando el usuario decida (orden aprobada)»). No lo cambies aquí. | |
| 6.3 | **[Administrador]** Vuelve a «Corridas» y pulsa **«Nueva corrida»**. | — | Ventana «Nueva corrida» con Cliente, Desde, Hasta y las casillas «Venta de producto despachado» y «Flete de los envíos de transporte». Ayuda del cliente: «Sin cliente: todos los que tengan algo por facturar.» | |
| 6.4 | **[Administrador]** Elige el cliente y deja un período que incluya hoy. | Cliente `PRUEBA-FARM 1` | Cliente elegido; Desde y Hasta cubren la fecha del despacho de V1. | |
| 6.5 | **[Administrador]** Pulsa **«Generar»**. | — | Ventana «Corrida #N» (anótalo) con la factura en borrador de `PRUEBA-FARM 1` y «Total de la corrida: …». El total coincide con el total de la orden del paso 4.14. | |
| 6.6 | **[Administrador]** Pulsa **«Marcar como revisada»**. | — | Aviso «Corrida #N revisada.» y estatus «Revisada». | |
| 6.7 | **[Administrador]** Pulsa **«Aprobar y emitir»**. | — | Pide confirmar la identidad: ventana **«Confirme su identidad»** con «Contraseña». | |
| 6.8 | **[Administrador]** Escribe tu contraseña y confirma. | Tu contraseña | Aviso «Corrida #N aprobada: facturas emitidas.» Estatus «Aprobada»; la factura queda «Emitida» (anota su número FAC-… como F1). | |
| 6.9 | **[Administrador]** Pulsa **«Cerrar»**. | — | Vuelves a la lista de corridas con la corrida «Aprobada». | |
| 6.10 | **[Administrador]** Abre **Contabilidad → Ventas** y la pestaña **«QuickBooks»**. | — | Panel **«Facturas por pasar a QuickBooks»** con la fila de F1: fecha, número de factura (con «Órdenes: OV-…» de V1), cliente y total. | |
| 6.11 | **[Administrador]** Pulsa **«ver datos»** en la fila. | — | Ventana «Datos nuevos para QuickBooks · FAC-…»: nombre en QuickBooks del cliente, términos, y los productos nuevos (ítem = SKU, precio, costo y si «Lleva IVU»). Cierra. | |
| 6.12 | **[Administrador]** Pulsa **«Exportar a QuickBooks»**. | — | Ventana «Exportar a QuickBooks»: «Salen todas las facturas por pasar: 1 ($…). Exportar no las marca: después de importar el archivo le preguntamos cuáles entraron.» Casilla **«Incluir los clientes y productos nuevos»** marcada por omisión con su ayuda. | |
| 6.13 | **[Administrador]** Pulsa **«Exportar y bajar el archivo»**. | — | Se descarga un archivo `teikem-quickbooks-AAAAMMDD-HHmm.iif`. Aviso «Se bajó el archivo …». La ventana cambia a **«¿Ya importaste estas 1?»** con la ayuda «Importe el archivo en QuickBooks (Archivo → Utilidades → Importar → Archivos IIF). Desmarque las que QuickBooks no aceptó: saldrán otra vez en el próximo archivo.» | |
| 6.14 | **[Equipo técnico / Oficina]** Abre el `.iif` con un editor de texto (Bloc de notas). | — | Es un archivo de texto con columnas separadas por **tabulador**, renglones con fin de línea de Windows y fechas `MM/DD/AAAA`. **Estructura exacta, en este orden** (los bloques de productos y de clientes solo salen si la casilla «Incluir los clientes y productos nuevos» estaba marcada y hay algo nuevo): **(a)** `!INVITEM` con las columnas `NAME, INVITEMTYPE, DESC, PURCHASEDESC, ACCNT, ASSETACCNT, COGSACCNT, PRICE, COST, TAXABLE` y un renglón `INVITEM` por producto **suelto o pieza de kit** (`PRUEBA-A`, `PRUEBA-B`, `PRUEBA-C`, por orden de SKU; el kit `PRUEBA-KIT1` **no** sale como ítem), tipo `INVENTORY`, cuentas `Sales` / `Inventory Asset` / `Cost of Goods Sold`, precio y costo de la ficha (`PRUEBA-A`: `5.00` y `2.00`; `PRUEBA-B`: `8.00` y `3.00`; `PRUEBA-C`: `3.00` y `1.00`) y `Y` si es gravable; **(b)** `!CUST` (`NAME, COMPANYNAME, BADDR1…BADDR5, SADDR1…SADDR5, PHONE1, PHONE2, EMAIL, CONT1, TERMS, LIMIT, RESALENUM, NOTE`) y un renglón `CUST` con `PRUEBA-FARM 1` si el cliente es nuevo para QuickBooks (el código del cliente en Teikem va en `NOTE`); **(c)** los tres encabezados fijos `!TRNS` (`TRNSID, TRNSTYPE, DATE, ACCNT, NAME, AMOUNT, DOCNUM, MEMO, CLEAR, TOPRINT, NAMEISTAXABLE, DUEDATE, TERMS`), `!SPL` (`SPLID, TRNSTYPE, DATE, ACCNT, NAME, AMOUNT, DOCNUM, MEMO, CLEAR, QNTY, PRICE, INVITEM, TAXABLE, EXTRA`) y `!ENDTRNS`; **(d)** la factura: un renglón `TRNS` de tipo `INVOICE`, cuenta `Accounts Receivable`, cliente `PRUEBA-FARM 1`, **monto positivo = total de la factura** (con IVU 11.5 %: `46.83`), `DOCNUM` = el FAC-… de F1, `MEMO` = el número de la orden (el OV-… de V1), `NAMEISTAXABLE` `Y`, fecha de vencimiento y el término de QuickBooks (vacío si el término no está mapeado en Ajustes → Operación → QuickBooks); luego **un renglón `SPL` por línea, con el monto y la cantidad en NEGATIVO**; y al final un `SPL` del IVU y `ENDTRNS`. **El kit sale desglosado en sus piezas** (el monto del kit, 12.00, se reparte a prorrata del precio de lista y cierra al centavo): `SPL` cuenta `Sales`, `PRUEBA-A`, cantidad `-2`, precio `3.335`, monto `-6.67`, memo `PRUEBA PRODUCTO A (PRUEBA-KIT1)`; `SPL` `PRUEBA-B`, cantidad `-1`, precio `5.33`, monto `-5.33`, memo `PRUEBA PRODUCTO B (PRUEBA-KIT1)`; `SPL` `PRUEBA-C`, cantidad `-10`, precio `3.00`, monto `-30.00`, memo `PRUEBA PRODUCTO C`; todas con `TAXABLE` `Y`. El IVU va en un `SPL` de cuenta `Sales Tax Payable`, memo `IVU`, monto `-4.83`, `INVITEM` `IVU`, `TAXABLE` `N` y `EXTRA` `AUTOSTAX`. **La transacción suma 0.00** (46.83 − 6.67 − 5.33 − 30.00 − 4.83). Si tu IVU no es 11.5 %, cambian el monto del IVU y el total, no la estructura. Cualquier otra estructura es un hallazgo. | |
| 6.15 | **[Oficina — paso manual externo, en QuickBooks Desktop de PRUEBA]** En QuickBooks: menú **Archivo › Utilidades › Importar › Archivos IIF…**, escoge el archivo y acepta. | El `.iif` | **Lo hace la oficina en QuickBooks; Teikem no lo hace.** Anota qué dijo QuickBooks: "importó sin errores" o el texto del error. Verifica en QuickBooks que la factura quedó con el cliente, las líneas y el total. Si no hay QuickBooks de prueba, anota «no se hizo». | |
| 6.16 | **[Administrador]** Vuelve a Teikem y pulsa **«Todavía no»**. | — | Se cierra la pregunta sin marcar nada: la factura **sigue** en el panel «Facturas por pasar a QuickBooks». | |
| 6.17 | **[Administrador]** Repite 6.12 y 6.13. | — | Ahora la pregunta trae el aviso «1 de estas ya habían salido el … en otro archivo.» (sale el mismo número de factura otra vez). | |
| 6.18 | **[Administrador]** Si en 6.15 se importó bien: pulsa **«Sí, ya están (1)»**. Si no se importó, déjala pendiente y anótalo. | — | La factura **desaparece** de la lista «por pasar». | |
| 6.19 | **[Administrador]** Pulsa **«Ver las ya pasadas»**. | — | Panel «Ya pasadas a QuickBooks» con F1, quién y cuándo. **No pulses «Quitar la marca».** | |
| 6.20 | **[Administrador]** Negativo: con la lista vacía mira el panel. | — | Dice «No hay facturas por pasar a QuickBooks.» (el mismo texto que da el servidor con **HTTP 422** si se pidiera exportar sin nada por pasar). | |
| 6.21 | **[Oficina]** Abre Ventas → «QuickBooks». | — | Ve las facturas y puede exportar y marcar. No puede aprobar corridas: en Contabilidad → Facturación no tiene «Aprobar y emitir» (por API responde **HTTP 403 sin mensaje**: el servidor lo corta antes de entrar a la acción y no escribe el texto «Falta el permiso…»). | |
| 6.22 | **[Consulta]** Abre Contabilidad → Ventas. | — | **No** ve la pestaña «QuickBooks» (le faltan los tres permisos `sales.quickbooks.*`). | |
| 6.23 | **[Todos los pasos nuevos]** Revisa idioma, tema y ancho en la corrida, el panel y la ventana de exportar. | — | Todo traducido y legible; sin scroll horizontal a 360 px. | |

---

## Libreto 7 — Análisis de ventas

**Objetivo:** recorrer el módulo de análisis: por representante, por ruta, movimiento de productos, gráficos, cuotas e importación del historial de QuickBooks con «Simular».
**Pantalla:** **Análisis → Análisis de ventas** (`/analytics/sales`).
**Quién:** [Supervisor de ventas] (`sales.analysis.manage`). [Consulta] (solo `sales.analysis.view`) para permisos.
**Datos:** la venta de V1 facturada en el libreto 6 (mes actual) y `docs/pruebas/datos-libreto/historial-ventas-PRUEBA.csv` (reporte «Sales by Item Detail» con formato real de QuickBooks y datos ficticios, validado contra el simulador: 7 líneas, de septiembre y octubre de 2026, con TOTAL 281.00). **No hay que importar el historial de verdad**: solo simular.

| # | Quién y qué hace | Con qué datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 7.1 | **[Supervisor de ventas]** Abre **Análisis → Análisis de ventas**. | — | Título «Análisis de ventas» y las pestañas, en este orden: «Por ruta» (**es la que abre por omisión**: la dirección no lleva `?tab=`), «Por representante», «Por cadena», «Movimiento de productos», «Gráficos» y «Configuración». Puede salir arriba el aviso «Para que el análisis cuadre falta:» con renglones (clientes sin ruta, sin fecha de corte…). Anótalos. | |
| 7.2 | **[Supervisor de ventas]** Como la pantalla abre en «Por ruta», pulsa la pestaña **«Por representante»** (la dirección pasa a llevar `?tab=rep`). | — | Filtros «Mes» y «Comparar con» (la barra de filtros se titula «Mes del análisis»). Por omisión, el último mes completo contra el anterior. | |
| 7.3 | **[Supervisor de ventas]** Cambia «Mes» al **mes actual**. | — | Bloque «Cifras del mes» con tres tarjetas: «Venta de {mes}», «Cambio contra {mes}» y «Cumplimiento de la cuota total» (con «de una cuota de …»). | |
| 7.4 | **[Supervisor de ventas]** Lee «Comparativo por ruta y representante». | — | Una fila por representante con su ruta, venta del mes de comparación, venta del mes, Cambio $, Cambio %, Cuota $ y Cumplimiento (coloreado). Si aún no hay representantes de prueba, la tabla puede venir vacía: anótalo. | |
| 7.5 | **[Supervisor de ventas]** Lee **«Totales y conciliación»**. | — | «Total de las rutas», «Sin representante», «Envío y otros cargos», «Total del mes» y «Diferencia por revisar». **La diferencia debe ser 0.00.** La venta de V1 (solo producto, sin IVU: 42.00) aparece en «Sin representante» mientras PRUEBA-FARM 1 no tenga representante ni ruta. | |
| 7.6 | **[Supervisor de ventas]** Mira la sección **«Líneas»**. | — | Una fila por línea de producto con su venta, su participación (% venta neta y % antes de descuentos) y el líder por dólares. La marca de los productos de prueba (`PRUEBA`) aparece como su propia línea si no está asignada a una (aviso «marca(s) sin línea»). | |
| 7.7 | **[Supervisor de ventas]** Abre **«Movimiento de productos»**. | — | URL con `tab=movement`. Filtros «Desde» y «Hasta» («Rango de meses»). Bloque «Cifras del rango» con cuatro tarjetas: «Venta de producto», «Unidades vendidas», «{n} de {total} productos con venta» y «Productos con menos de 2 semanas de cobertura». | |
| 7.8 | **[Supervisor de ventas]** En **«Resumen por producto»** pulsa el grupo de columnas **«Inventario y cobertura»**. | — | Salen Existencia hoy, Reservado, Disponible y «Semanas de cobertura» (con color). Para `PRUEBA-C`: existencia 190. Pulsa **«Reorden»**: sale el punto de reorden sugerido (en rojo si ya toca pedir). | |
| 7.9 | **[Supervisor de ventas]** Mira la matriz **«Por mes»** → «Unidades por mes». | — | Matriz producto × mes con escala de color. `PRUEBA-C` 10 unidades en el mes actual (las de V1) y las piezas del kit: `PRUEBA-A` 2 y `PRUEBA-B` 1 (el análisis reparte el kit entre sus piezas, igual que el archivo de QuickBooks; el kit `PRUEBA-KIT1` **no** sale como producto). | |
| 7.10 | **[Supervisor de ventas]** Abre **«Gráficos»**. | — | «Período de los gráficos» (Desde, Hasta, «Mes de las cuotas») y el botón «Imprimir presentación o guardar PDF» (no lo pulses). Cinco gráficos: «Venta por mes», «Venta contra cuota por representante», «Participación por línea», «Unidades por mes de los 6 principales» y «Cobertura por producto», cada uno con «Ver los datos». | |
| 7.11 | **[Supervisor de ventas]** Abre **«Configuración»**. | — | Sub-pestañas «Secciones de la configuración»: Rutas, Representantes, Cuotas, «Líneas y marcas», «Clientes sin representante», Ajustes, «Importar historial» y «Emparejar a mano». | |
| 7.12 | **[Supervisor de ventas]** Abre **«Cuotas»**. | — | Rejilla de representantes por 12 meses del año («Año»). Las celdas vacías muestran tenue la cuota heredada («Vale la cuota de {mes}»). Escribe `1000` en una celda y verás «Guardar (1)» y «Descartar cambios»; pulsa **«Descartar cambios»** (nada se guarda hasta «Guardar»). | |
| 7.13 | **[Supervisor de ventas]** Abre **«Importar historial»**. | — | Panel «Importar historial de QuickBooks» con tres pasos (en QuickBooks sacar el reporte «Sales by Item Detail»; subirlo y pulsar «Simular»; si todo está bien, «Importar de verdad») y la tabla «Historial importado». | |
| 7.14 | **[Supervisor de ventas]** Elige el archivo de ventas. | «Reporte de ventas (Sales by Item Detail, CSV)»: `historial-ventas-PRUEBA.csv` | El nombre del archivo aparece junto al campo. (Hay también «Reporte de compras (Purchases by Item Detail, CSV)» y «Fecha de corte (opcional)»: déjalos.) «Importar de verdad» está apagado y dice «Simule primero con estos mismos archivos.» | |
| 7.15 | **[Supervisor de ventas]** Pulsa **«Simular»**. | — | Mientras trabaja dice «Simulando…». El informe se titula «Simulación» y dice **«no se guardó nada»**. Con `historial-ventas-PRUEBA.csv` y los clientes `PRUEBA-FARM 1`, `PRUEBA-FARM 2` y `PRUEBA-OTRA 1` creados, trae: «Líneas leídas» **7** (y se guardarían 7); «TOTAL del reporte» **281.00** con **«cuadra»** (la suma de las líneas también da 281.00; si dice «no cuadra», anótalo); fechas del 2026-09-15 al 2026-10-20; «Por clase»: Producto 6 líneas (282.00) y Descuento 1 línea (−1.00); «Totales por mes (para cuadrar con QuickBooks)»: 2026-09 = 140.00 y 2026-10 = 141.00; «Clientes sin emparejar (1)»: `PRUEBA-HISTORICO SIN EMPAREJAR` (a propósito, para ver la lista); «Ítems sin emparejar (1)»: `PRUEBA-HIST-X (PRUEBA ITEM SOLO EN HISTORIAL)` (a propósito); y la ayuda «Créelos o corríjalos en Teikem y vuelva a simular, o importe igual y enlácelos después en «Emparejar a mano».». Los productos `PRUEBA-A`, `PRUEBA-B` y `PRUEBA-C` salen emparejados. | |
| 7.16 | **[Supervisor de ventas]** Negativo de archivo: pon el archivo de compras de QuickBooks (el del libreto 2) en el campo «Reporte de ventas» y pulsa «Simular». | `compras-quickbooks-PRUEBA.csv` | El archivo sí se reconoce como reporte (trae Type, Date, Qty y Amount) y por sus columnas `Source Name` y `Cost Price` se detecta de compras, así que sale exactamente: «El archivo compras-quickbooks-PRUEBA.csv es un reporte de compras pero se indicó como de ventas.» **(HTTP 400)**. (El otro mensaje, «…no parece un reporte «Sales by Item Detail» o «Purchases by Item Detail» de QuickBooks (faltan las columnas Type, Date, Qty y Amount).», solo sale con un archivo que no sea un reporte, por ejemplo un PDF o un CSV cualquiera.) | |
| 7.17 | **[Supervisor de ventas]** **No pulses «Importar de verdad»**, salvo que el equipo te lo autorice en una base desechable. Si lo autorizaron: confirma «¿Importar de verdad?» («Se guardará el historial de … Lo ya importado del mismo rango de fechas se reemplaza. ¿Seguir?»); repite la importación del mismo archivo y verifica que **no duplica** («Reemplaza el mismo archivo (N líneas)»). | — | Si no se hizo: anota «no se hizo». | |
| 7.18 | **[Consulta]** Abre Análisis → Análisis de ventas → «Configuración». | — | Todo es de **solo lectura**: «Solo lectura: para cambiar la configuración del análisis hace falta el permiso «Administrar el análisis de ventas».» No hay «Importar» ni botones de guardar. | |
| 7.19 | **[Todos los pasos nuevos]** Revisa idioma, tema y ancho en las 4 pestañas. | — | Todo traducido; las tarjetas, tablas y gráficos legibles en oscuro (los gráficos usan colores del tema); a 360 px sin scroll horizontal de página (las tablas se desplazan dentro de su cuadro). | |

---

# PARTE 2 — Lo nuevo (Lotes 243 a 249)

## Libreto 8 — Lote 243: correo con la orden de venta completa al solicitarla

**Objetivo:** comprobar que al solicitar una orden de venta puede salir un correo con la orden completa (líneas, piezas de kits, subtotal, envío, IVU, total, quién autorizó y firma), una copia para el personal y otra para el cliente; y ver el correo antes de mandarlo con la «Vista previa».
**Pantalla:** **Sistema → Reglas de aviso**.
**Quién:** [Administrador] (`notifications.manage`, `sales.view`). [Solo avisos] y [Consulta] para permisos.
**IMPORTANTE (TEST):** el correo de TEST **no llega a la dirección del cliente**. Todo correo a una dirección que no sea `@cerevelo.com` sale **desviado a `teikem@cerevelo.com`** por diseño. Por eso, **dónde se ve el correo**: (1) en la **«Vista previa»** de la regla (sin mandar nada); (2) en la pestaña **«Registro»** de Reglas de aviso, que dice por destinatario si se envió, se omitió y por qué; (3) en el buzón `teikem@cerevelo.com`, que **solo lo revisa el dueño**: pídele que mire el correo de V3 y te diga el asunto, la tabla de líneas, el total y si trae la firma adjunta. Este libreto manda **como máximo 2 solicitudes con la regla activa** (V3 y V4): no hagas más.
**Datos:** clientes `PRUEBA-FARM 1` (con el contacto `PRUEBA Contacto`, correo `teikem+cliente-prueba-farm-1@cerevelo.com`) y `PRUEBA-SIN CADENA 1` (sin correo).

| # | Quién y qué hace | Con qué datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 8.1 | **[Administrador]** Abre **Sistema → Ajustes de la compañía → Operación → Ventas** y busca la línea de ayuda del correo. | — | Dice: «El correo con la orden al solicitarla se enciende en Sistema → Reglas de aviso (evento «Orden de venta solicitada»).» con el enlace «Abrir Reglas de aviso». No hay interruptor nuevo ahí. | |
| 8.2 | **[Administrador]** Abre **Sistema → Reglas de aviso**. | — | Título «Reglas de aviso» con las pestañas «Reglas» y «Registro». Botón «Nueva regla». | |
| 8.3 | **[Administrador]** Pulsa **«Nueva regla»** y elige el **«Evento»**. | «Orden de venta solicitada»; «Nombre de la regla»: `PRUEBA-correo orden` | La ayuda del evento dice que no se cambia después de crear la regla. La regla **ya trae** el destinatario «Vendedor de la orden» (tipo «Del evento») y, en «Texto», el correo con la variable `{orderDetail}`. | |
| 8.4 | **[Administrador]** En «A quién avisar» pon **Tipo = «Del evento»** y escoge **«Cliente de la orden»**; pulsa «Agregar». | — | La lista de destinatarios tiene «Vendedor de la orden» y «Cliente de la orden». La ayuda del tipo «Del evento»: «Sale del propio aviso, por ejemplo el vendedor de la orden. Si no se encuentra a nadie, el Registro explica por qué.» | |
| 8.5 | **[Administrador]** En «Canales y textos» enciende **«Enviar por Correo»** y **deja apagados** los demás canales. | — | El canal Correo queda encendido. | |
| 8.6 | **[Administrador]** Negativo: escribe `{orderDetail}` dentro del **«Asunto (español)»** y guarda. | `Orden {orderDetail}` | «La variable {orderDetail} es un bloque y solo puede ir en el texto, no en el asunto.» **(HTTP 400)**. Quita la variable del asunto. | |
| 8.7 | **[Administrador]** **Deja la regla apagada** (casilla «Regla activa» sin marcar) y pulsa guardar. | — | Aviso «Regla «PRUEBA-correo orden» creada.» La lista la muestra con «Activa» apagada. Con la regla apagada **no sale ningún correo**. | |
| 8.8 | **[Ventas 1]** Crea y solicita una orden con el asistente (como 4.2 a 4.19, versión corta: cliente `PRUEBA-FARM 1`, `PRUEBA-C` × 2, «Recogido»). En el paso 1 escribe en **«Nota del pedido»** el texto `<b>prueba</b>`. | Nota `<b>prueba</b>` | «Pedido enviado» con un número OV-… (anótalo como **V2**). **No sale correo** (regla apagada): el Registro sigue vacío. | |
| 8.9 | **[Administrador]** En Reglas de aviso abre la regla y pulsa **«Vista previa»** (sin número de orden). | — | Ventana «Vista previa del correo». Dice «Con datos de ejemplo.» Filtros «Idioma» (Español / Inglés) y «Para quién» (Personal / Cliente). Muestra el «Asunto», el correo y los adjuntos (con datos de ejemplo trae un adjunto de ejemplo, `firma-OV-….png`; no dice «Sin adjuntos»). | |
| 8.10 | **[Administrador]** Escribe el número de V2 en **«Número de orden (opcional; sin él se usa un ejemplo)»** y pulsa **«Actualizar»**. «Para quién»: **Personal**. | `OV-…` de V2 | El correo del personal trae: encabezado de la orden, datos generales, la **tabla de líneas completa** (con las piezas del kit si lo hubiera), subtotal, envío, **IVU**, **total**, quién autorizó y la **firma** (la lista de adjuntos la menciona), y el botón «Abrir la orden en Teikem» (si el ambiente tiene su dirección web configurada). La nota `<b>prueba</b>` se ve **como texto literal**, con las etiquetas, no en negrita. | |
| 8.11 | **[Administrador]** Cambia «Para quién» a **«Cliente»** y pulsa «Actualizar». | — | La copia al cliente **no** trae lo interno: ni la nota interna, ni el botón «Abrir la orden en Teikem». Sí trae las líneas, los totales y la firma. | |
| 8.12 | **[Administrador]** Cambia «Idioma» a **«Inglés»**. | — | Las etiquetas del correo salen en inglés; los datos (por ejemplo el nombre del almacén) siguen como están. | |
| 8.13 | **[Administrador]** Negativo: escribe un número que no existe y pulsa «Actualizar». | `OV-99999` | «Orden de venta 'OV-99999' no encontrada.» **(HTTP 404)** (o «Orden de venta no encontrada.»). | |
| 8.14 | **[Solo avisos]** (opcional) Abre una regla del evento «Orden de venta solicitada» y pide la vista previa **con** el número de V2. | `OV-…` de V2 | «Falta el permiso 'sales.view'.» **(HTTP 403)**. Sin número (con el ejemplo) sí funciona. | |
| 8.15 | **[Administrador]** Ficha de `PRUEBA-FARM 1` → contactos: abre `PRUEBA Contacto` y marca **«Recibe avisos por correo»**. | — | Se guarda y la lista de contactos muestra el chip de avisos por correo. Si quitas el correo al contacto y lo dejas marcado, sale «Marcado para avisos pero sin correo: agréguele un correo.» (devuélvele su correo). | |
| 8.16 | **[Administrador]** Vuelve a la regla, marca **«Regla activa»** y guarda. | — | Regla activa. (A partir de aquí cada solicitud manda correo; **solo V3 y V4**.) | |
| 8.17 | **[Ventas 1]** Crea y solicita **V3**: cliente `PRUEBA-FARM 1`, `PRUEBA-C` × 2, «Recogido», con firma. | — | «Pedido enviado»; anota V3. | |
| 8.18 | **[Administrador]** Abre Reglas de aviso → pestaña **«Registro»** («Registro de envíos»). | — | Hay filas para V3 con Evento «Orden de venta solicitada», Canal «Correo» y Destinatario «(Vendedor de la orden)» y «(Cliente de la orden)». Estado: «Enviado» (o «En proceso» un momento) para «(Cliente de la orden)». Para **«(Vendedor de la orden)»** sale **«Omitido»** con el detalle «La orden no tiene un vendedor con usuario activo en la compañía.»: en el libreto 8 las órdenes todavía no tienen vendedor (las rutas se crean en el libreto 9); se vuelve a verificar con una orden nueva después del libreto 9. Si dice «Falló» o un «Omitido» distinto, anota el detalle. | |
| 8.19 | **[Dueño]** Pide que revise el buzón `teikem@cerevelo.com`. | — | Llegó el correo de V3 (el del personal y la copia al cliente, ambos desviados): asunto con el número, la tabla con todas las líneas, total, y la firma adjunta. Anota lo que te diga. | |
| 8.20 | **[Ventas 1]** Crea y solicita **V4**: cliente `PRUEBA-SIN CADENA 1` (sin correo), `PRUEBA-C` × 1, «Recogido». | — | «Pedido enviado»; anota V4. | |
| 8.21 | **[Administrador]** En el Registro mira las filas de V4. | — | «(Cliente de la orden)» queda **«Omitido»** con el detalle «El cliente no tiene correo principal ni contactos marcados con correo.» El del vendedor también sale **«Omitido»** («La orden no tiene un vendedor con usuario activo en la compañía.»), porque en este libreto las órdenes aún no tienen vendedor; con una orden posterior al libreto 9 (con ruta y vendedor) sí saldría «Enviado». | |
| 8.22 | **[Administrador]** Apaga de nuevo **«Regla activa»** al terminar. | — | Regla apagada (para que las pruebas siguientes no manden más correo). | |
| 8.23 | **[Consulta]** Abre Sistema → Reglas de aviso. | — | No entra o no ve «Nueva regla» (se necesita `notifications.manage`). | |
| 8.24 | **[Todos los pasos nuevos]** Revisa idioma, tema y ancho en la lista de reglas, el modal de la regla y la ventana «Vista previa del correo». | — | Todo traducido y legible; la vista previa se ve completa; a 360 px no hay scroll horizontal de página. | |

---

## Libreto 9 — Lote 244: rutas de venta

**Objetivo:** crear rutas de venta con titular y apoyo, asignarles clientes y vendedor preferido, ver el vendedor y la ruta de cada orden, y medir la venta y la cuota por ruta.
**Pantalla:** **Análisis → Análisis de ventas → «Configuración»**; ficha del cliente (**Listas → Clientes y contratos**); orden de venta.
**Quién:** [Administrador] o [Supervisor de ventas] (`sales.analysis.manage`). [Consulta] para permisos.
**Datos:** rutas `PRUEBA-RUTA NORTE` y `PRUEBA-RUTA SUR`; personas: **Ventas 1** (titular de la norte), **Ventas 2** (apoyo), **Supervisor de ventas** (titular temporal y titular de la sur); clientes `PRUEBA-FARM 1` y `PRUEBA-FARM 2`.
**Una ruta de venta no es la ruta de entrega:** solo decide de quién es una venta.

| # | Quién y qué hace | Con qué datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 9.1 | **[Supervisor de ventas]** Abre **Análisis → Análisis de ventas → «Configuración» → «Rutas»**. | — | Lista de rutas («las rutas de venta (Cadenas, Norte, Metro…)») con Titular, Apoyos, Clientes, «Cuota vigente» y el botón **«Nueva ruta»**. | |
| 9.2 | **[Supervisor de ventas]** Pulsa **«Nueva ruta»** y crea dos. | Nombres `PRUEBA-RUTA NORTE` y `PRUEBA-RUTA SUR` | Ambas salen en la lista **«Sin titular»**, con 0 clientes. | |
| 9.3 | **[Supervisor de ventas]** Negativo: crea otra con el mismo nombre. | `PRUEBA-RUTA NORTE` | «Ya hay una ruta activa con ese nombre.» **(HTTP 409)**. | |
| 9.4 | **[Supervisor de ventas]** Abre **Pulso del día** (menú Análisis) y busca «Necesita tu atención». | — | Hay una fila **«Ruta de venta sin titular: PRUEBA-RUTA NORTE»** (y otra de la SUR) con el motivo «No tiene titular vigente». «Revisar la ruta de venta …» abre Configuración → Rutas. Es solo un aviso. | |
| 9.5 | **[Supervisor de ventas]** En la fila de `PRUEBA-RUTA NORTE` pulsa **«Personas»**. | — | Ventana «Personas de PRUEBA-RUTA NORTE»: «Esta ruta de venta no tiene personas.» y el botón «Agregar persona». | |
| 9.6 | **[Supervisor de ventas]** **«Agregar persona»**: persona **Supervisor de ventas**, papel **«Titular»**, «Desde» hoy. | — | Aviso «Se agregó a … a la ruta.» En «Vigentes»: la persona, su papel, «Desde», «Hasta» («Sin fecha de cierre») y el estado «Vigente». Ayuda del papel: «Una ruta tiene un solo titular vigente; si agrega otro, el anterior se cierra.» | |
| 9.7 | **[Supervisor de ventas]** Agrega a **Ventas 2** con papel **«Apoyo»**. | — | Dos filas vigentes: el titular y el apoyo. | |
| 9.8 | **[Supervisor de ventas]** Agrega a **Ventas 1** con papel **«Titular»**. | — | Ventas 1 queda de titular. El titular anterior (Supervisor de ventas) **se cierra solo**: sale de «Vigentes» y aparece con «Mostrar el historial» como «Cerrada». Vigentes: Ventas 1 (titular) y Ventas 2 (apoyo). | |
| 9.9 | **[Supervisor de ventas]** Negativo 1: agrega otra vez a **Ventas 1** como «Titular». | — | «La persona ya es titular de esta ruta.» **(HTTP 409)**. | |
| 9.10 | **[Supervisor de ventas]** Negativo 2: agrega a **Ventas 1** como «Apoyo». | — | «La persona es la titular de esta ruta: cierre su asignación antes de ponerla de apoyo.» **(HTTP 409)**. | |
| 9.11 | **[Supervisor de ventas]** Negativo 3: agrega a **Ventas 2** como «Apoyo» otra vez. | — | «La persona ya es apoyo de esta ruta.» **(HTTP 409)**. | |
| 9.12 | **[Supervisor de ventas]** Agrega al **Supervisor de ventas** como «Apoyo» y pulsa **«Cerrar»** en su fila. Escribe una fecha de cierre de **mañana**. | Mañana | «La fecha de cierre no puede ser futura.» **(HTTP 400)**. Pon la fecha de **hoy**: «Se cerró la asignación de …» y la persona sale de «Vigentes». | |
| 9.13 | **[Supervisor de ventas]** Agrega a **Oficina** como «Apoyo» y pulsa **«Anular»** en su fila (error de captura). | — | «Se anuló la asignación de …». Solo se ve con «Mostrar las anuladas». El historial conserva la asignación cerrada del Supervisor. | |
| 9.14 | **[Supervisor de ventas]** Abre **«Representantes»** → **«Nuevo representante»**; escribe un nombre y **no** escojas usuario; guarda. | Nombre `PRUEBA-REP SUR` | «El usuario es obligatorio.» (la pantalla, sin llamada); el servidor diría «Escoja el usuario del representante: el vendedor siempre es un usuario de Teikem.» **(HTTP 400)**. | |
| 9.15 | **[Supervisor de ventas]** Vuelve a crear el representante con **usuario = Supervisor de ventas** y **ruta = `PRUEBA-RUTA SUR`**. | — | Guarda. Como la ruta SUR está activa y sin titular, aviso «… quedó como titular de su ruta.» (el Supervisor pasa a titular de la SUR). | |
| 9.16 | **[Supervisor de ventas]** Abre la ficha de `PRUEBA-FARM 1` (**Listas → Clientes y contratos**) y busca el panel **«Venta»** (así se titula en pantalla; viene **plegado**: ábrelo con su flecha; ya plegado muestra a la derecha la ruta y el vendedor). No lo confundas con el apartado «Ventas» del perfil del cliente (SURI, envío y firma), que es otra cosa. | — | Dice «Sin ruta de venta». | |
| 9.17 | **[Supervisor de ventas]** Negativo: intenta escoger un **«Vendedor preferido»** sin ruta. | — | El campo **«Vendedor preferido» está apagado** y su ayuda dice «El cliente necesita una ruta antes de asignarle un vendedor preferido.» (no hay forma de guardar un preferido sin ruta desde la pantalla; ese mismo texto con **HTTP 400** lo da el servidor si se llama al API, [Equipo técnico]). | |
| 9.18 | **[Supervisor de ventas]** Escoge la ruta **`PRUEBA-RUTA NORTE`** y guarda. | — | Aviso «Se guardó la venta del cliente.» Etiqueta «Ruta propia». «Equipo de la ruta»: **Titular** Ventas 1; **Apoyos** Ventas 2. | |
| 9.19 | **[Supervisor de ventas]** Escoge **Ventas 2** como «Vendedor preferido» y guarda. | — | Se guarda. «Vendedor propuesto» dice Ventas 2 («preferido del cliente»). El selector solo ofrece personas de la ruta (si ofrece otras, anótalo). | |
| 9.20 | **[Supervisor de ventas]** **Configuración → «Clientes sin representante»**: en el panel **«Clientes sin ruta de venta»** busca `PRUEBA-FARM`, marca `PRUEBA-FARM 2`, en «Asignar a la ruta…» escoge `PRUEBA-RUTA NORTE` y pulsa **«Asignar ruta»**. | — | «Se asignó la ruta a 1 clientes.» | |
| 9.21 | **[Supervisor de ventas]** Pulsa **«Pasar rutas desde representantes»** y luego **«Simular»**. | — | Ventana «Crear las rutas desde los representantes». Resultado: «Clientes con ruta propia: N», «Titulares nuevos: N», «Apoyos nuevos: N», «Representantes sin usuario (no se pueden pasar)» y «Rutas con varios representantes», con «Simulación: no se guardó nada.» **No pulses «Aplicar»** (cambiaría a todos los clientes de la base de TEST) salvo que el equipo lo autorice. | |
| 9.22 | **[Ventas 1]** **Contabilidad → Ventas → «Con formulario»** (si el botón pequeño dice «Con asistente», ya estás en formulario) → crea una orden de `PRUEBA-FARM 1` con `PRUEBA-C` × 1. **No la solicites todavía.** | — | Ventana de la orden (borrador). El campo **«Vendedor»** muestra a **Ventas 2** con la marca «Propuesto» y la línea «Ruta de venta» dice `PRUEBA-RUTA NORTE`. | |
| 9.23 | **[Ventas 1]** Pulsa **«Guardar borrador»** y luego **«Solicitar…»** → **«Solicitar y reservar»**. | — | «Orden OV-… guardada.» y «Orden OV-… solicitada: el inventario quedó reservado.» (anótala como **V5**). | |
| 9.24 | **[Supervisor de ventas]** Cambia el vendedor preferido de `PRUEBA-FARM 1` a **Ventas 1** y vuelve a abrir V5. | — | V5 sigue con **Ventas 2** y `PRUEBA-RUTA NORTE`: la copia se congeló al solicitarla y **no cambia**. Devuelve el preferido a Ventas 2. | |
| 9.25 | **[Supervisor de ventas]** En la lista de **Órdenes de venta** busca las columnas y filtros nuevos. | — | Columnas «Ruta de venta» y «Vendedor» (en un borrador salen «—»). Filtros «Ruta de venta» (con «Todas las rutas») y «Vendedor» (con «Todos los vendedores» y «Sin vendedor»). V5 sale con su ruta y su vendedor. | |
| 9.26 | **[Supervisor de ventas]** **Configuración → «Ajustes»** → **«La cuota se mide por»** → **«Ruta de venta»** → guardar. | — | «Se guardó cómo se mide la cuota.» | |
| 9.27 | **[Supervisor de ventas]** **Configuración → «Cuotas»** → «Cuotas por ruta de venta»; en `PRUEBA-RUTA NORTE` del mes actual escribe `1000` y pulsa **«Guardar (1)»**. | `1000` | «Cuotas guardadas (1 mes(es)).» Se ven «Cuota vigente total» y «Total por rutas». La que no cuenta dice «no es la que cuenta para el análisis». | |
| 9.28 | **[Supervisor de ventas]** Abre la pestaña **«Por ruta»**, mes actual. | — | «Cifras del mes»; «La cuota se mide por ruta de venta»; «Comparativo por ruta de venta» con `PRUEBA-RUTA NORTE` (Titular Ventas 1, cuota 1000.00, cumplimiento); botones «Desplegar todas» y «Plegar todas» para ver las personas de cada ruta; «Por persona». «Totales y conciliación»: **«Diferencia por revisar» = 0.00**. | |
| 9.29 | **[Supervisor de ventas]** Abre «Por representante». | — | Sigue funcionando como en el libreto 7. | |
| 9.30 | **[Supervisor de ventas]** Devuelve **«La cuota se mide por»** a **«Persona (representante)»**. | — | Guardado. (Deja el ajuste como estaba.) | |
| 9.31 | **[Consulta]** Abre Configuración → «Rutas» → «Personas». | — | Ve la ventana pero **no** ve «Agregar persona», «Cerrar» ni «Anular». En la ficha del cliente no puede cambiar la ruta. | |
| 9.32 | **[Todos los pasos nuevos]** Revisa idioma, tema y ancho: Rutas, ventana «Personas», panel del cliente, campo «Vendedor» y pestaña «Por ruta». | — | Todo traducido; la fila de ruta no pasa de unos 48 px de alto; sin scroll horizontal a 360 px. | |

---

## Libreto 10 — Lote 245: cadenas

**Objetivo:** crear cadenas de clientes, agregar y quitar clientes (uno por uno y por nombre), ver la cadena en Clientes y en Órdenes de venta, y medir la venta por cadena.
**Pantalla:** **Listas → Cadenas** (`/catalog/chains`).
**Quién:** [Supervisor de ventas] (`sales.chain`, que trae `clients.read`). [Consulta] y [Ventas 2] para permisos.
**Una cadena no es una ruta:** agrupa clientes (como Walgreens o CVS) y **no cambia la ruta de venta del cliente**.
**Datos:** cadenas `PRUEBA-CADENA A` y `PRUEBA-CADENA OTRA`; clientes `PRUEBA-FARM 1`, `PRUEBA-FARM 2`, `PRUEBA-FARM 3`, `PRUEBA-FARMACIA 4`, `PRUEBA-OTRA 1` y `PRUEBA-SIN CADENA 1`.

| # | Quién y qué hace | Con qué datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 10.1 | **[Supervisor de ventas]** Abre **Listas → Cadenas**. | — | Título «Cadenas» y su ayuda («Grupos de clientes (Walgreens, CVS…). Un cliente pertenece a una sola cadena; una cadena no es una ruta y no cambia la ruta del cliente.»). Lista con Nombre, Clientes, Notas y Activa; buscador «Buscar cadena…»; interruptor «Ver inactivas»; botón «+ Nueva cadena»; a la derecha «Elija una cadena.» | |
| 10.2 | **[Supervisor de ventas]** Pulsa **«+ Nueva cadena»** y guarda **vacío**. | — | «El nombre de la cadena es obligatorio.» (la pantalla, sin llamada). | |
| 10.3 | **[Supervisor de ventas]** Crea las dos cadenas. | `PRUEBA-CADENA A` (notas `Cadena de prueba`) y `PRUEBA-CADENA OTRA` | Aviso «Cadena creada.» dos veces. Las dos salen con 0 clientes y «Activa». | |
| 10.4 | **[Supervisor de ventas]** Negativo: crea otra con el mismo nombre en minúsculas. | `prueba-cadena a` | «Ya hay una cadena activa con ese nombre.» **(HTTP 409)** (el nombre no distingue mayúsculas, acentos, puntos ni comas). | |
| 10.5 | **[Supervisor de ventas]** Elige `PRUEBA-CADENA A` en la lista. | — | Ficha a la derecha con los paneles «Datos», «Clientes de la cadena», «Agregar por nombre», «Venta» (y, del Lote 247, «Precios especiales» y «Ofertas»). Resumen «0 clientes activos · 0 inactivos · 0 en total». | |
| 10.6 | **[Supervisor de ventas]** Primero, en `PRUEBA-CADENA OTRA`: «Agregar clientes» → «Elegir clientes…» → `PRUEBA-OTRA 1` y `PRUEBA-FARM 3` → «Agregar 2». | — | «2 clientes agregados (0 ya estaban).» | |
| 10.7 | **[Supervisor de ventas]** En `PRUEBA-CADENA A`: «Agregar clientes» → `PRUEBA-FARM 1` → «Agregar 1». | — | «1 clientes agregados (0 ya estaban).» Resumen «1 clientes activos…». | |
| 10.8 | **[Supervisor de ventas]** En `PRUEBA-CADENA A` intenta agregar `PRUEBA-OTRA 1` (que está en la otra cadena). | — | Diálogo «Clientes en otra cadena»: «1 clientes ya están en otra cadena: ¿moverlos a esta?» con el botón «Moverlos». Pulsa **«Moverlos»**: «1 clientes movidos.» | |
| 10.9 | **[Supervisor de ventas]** Marca la casilla de `PRUEBA-OTRA 1` en la tabla y pulsa **«Quitar 1»**. | — | Diálogo «Quitar clientes de la cadena»: «Se quitarán 1 clientes de «PRUEBA-CADENA A». Los clientes quedan sin cadena.» Confirma: «1 clientes quitados.» Después devuélvelo a `PRUEBA-CADENA OTRA` desde su ficha (ver 10.17). | |
| 10.10 | **[Supervisor de ventas]** En el panel **«Agregar por nombre»** escribe el texto, deja «Palabra completa» **encendida** y pulsa **«Simular»**. | «El nombre empieza con»: `PRUEBA-FARM` | Resumen: «3 coincidencias · 1 por asignar · 0 por mover · 1 ya están · 1 en otra cadena (se saltan) · 0 excluidos». Tabla con Incluir, Código, Cliente, «Cadena actual» y Acción: `PRUEBA-FARM 1` «Ya está», `PRUEBA-FARM 2` «Asignar», `PRUEBA-FARM 3` «Se salta (otra cadena)». **`PRUEBA-FARMACIA 4` no aparece** (palabra completa: después de FARM sigue «ACIA»). **Aún no se escribió nada**: verifica en Clientes que `PRUEBA-FARM 2` sigue sin cadena. | |
| 10.11 | **[Supervisor de ventas]** Desmarca la casilla de `PRUEBA-FARM 2`. | — | Su fila pasa a **«Excluido»** sin volver a simular; el resumen baja a «0 por asignar … 1 excluidos». Vuelve a marcarla. | |
| 10.12 | **[Supervisor de ventas]** Enciende **«Mover también los que están en otra cadena»**. | — | Dice «Cambió el texto o un interruptor: vuelva a simular para poder aplicar.» y «Aplicar» se apaga. Pulsa «Simular»: `PRUEBA-FARM 3` ahora dice **«Mover»**; el resumen «3 coincidencias · 1 por asignar · 1 por mover · 1 ya están · 0 en otra cadena (se saltan) · 0 excluidos». | |
| 10.13 | **[Supervisor de ventas]** Pulsa **«Aplicar a 2 clientes»** y confirma. | — | Diálogo «Aplicar el alta por nombre»: «Se agregarán 2 clientes a «PRUEBA-CADENA A» (1 de ellos se mueven desde otra cadena).» Al confirmar: «2 clientes agregados a la cadena.» La cadena A queda con 3 clientes (`PRUEBA-FARM 1`, `2` y `3`). | |
| 10.14 | **[Supervisor de ventas]** Simula otra vez con el mismo texto y los mismos interruptores. | — | «0 por asignar … 0 por mover»: es **idempotente** (no hay nada que aplicar). | |
| 10.15 | **[Supervisor de ventas]** Negativos del alta por nombre: (a) texto `PR`; (b) texto `ZZZNOEXISTE`. | (a) `PR`; (b) `ZZZNOEXISTE` | (a) «Escriba al menos 3 letras del inicio del nombre.» **(HTTP 400)** (o el botón «Simular» apagado); (b) «Ningún cliente empieza con ese texto.» (la pantalla). | |
| 10.16 | **[Supervisor de ventas]** Intenta **«Desactivar»** `PRUEBA-CADENA A` y confirma. | — | Diálogo «Desactivar la cadena». Al confirmar: «La cadena tiene 3 clientes activos: quítelos de la cadena antes de desactivarla.» **(HTTP 409)**. La cadena sigue activa. | |
| 10.17 | **[Supervisor de ventas]** Ficha de `PRUEBA-OTRA 1` (**Listas → Clientes y contratos**) → panel **«Cadena»** (ayuda: «Un cliente pertenece a una sola cadena. Cambiarla no cambia su ruta de venta.»). Pon `PRUEBA-CADENA OTRA`. | — | Se guarda; el cliente muestra la cadena. Prueba también «Sin cadena» en un cliente y vuelve a ponerla. | |
| 10.18 | **[Supervisor de ventas]** En **Listas → Clientes y contratos** usa el filtro **«Cadena»**. | — | Opciones: «Todas las cadenas», «Sin cadena» y cada cadena activa. Con `PRUEBA-CADENA A`: 3 clientes. Con «Sin cadena»: aparecen `PRUEBA-SIN CADENA 1` y `PRUEBA-FARMACIA 4` (y también `PRUEBA-INT 1`, que tampoco tiene cadena; no es un error). La lista muestra la cadena como etiqueta junto al estatus. | |
| 10.19 | **[Supervisor de ventas]** En **Contabilidad → Ventas** mira la columna y el filtro **«Cadena»**. | — | V1 (de `PRUEBA-FARM 1`) muestra «PRUEBA-CADENA A»; las de `PRUEBA-SIN CADENA 1` muestran «—». Filtra por `PRUEBA-CADENA A`: salen solo las de sus clientes. **La cadena es la actual del cliente** (no una copia). | |
| 10.20 | **[Supervisor de ventas]** Abre **Análisis → Análisis de ventas → «Por cadena»**, mes actual. | — | «Resumen por cadena»; «Comparativo por cadena» con `PRUEBA-CADENA A` y su venta (la de V1: **42.00** en producto, sin IVU) y la fila **«Sin cadena»**; el triángulo «Ver los clientes de PRUEBA-CADENA A» despliega a `PRUEBA-FARM 1`. Aunque V1 se facturó **antes** de armar la cadena, su venta ya cuenta en ella (se atribuye a la cadena **actual**). «Conciliación»: «Suma de las cadenas» + «Sin cadena» = «Venta neta de {mes}» y **«Diferencia» $0.00**. Gráfico «Venta por cadena». | |
| 10.21 | **[Supervisor de ventas]** Ficha de `PRUEBA-CADENA A` → panel **«Venta»**. | — | «Venta neta por mes» y «Clientes de la cadena en el mes». | |
| 10.22 | **[Supervisor de ventas]** Crea `PRUEBA-CADENA VACIA` (sin clientes), «Desactivar» y confirma; luego activa «Ver inactivas» y «Reactivar». | — | «Cadena desactivada.» (la cadena sale de la lista y reaparece con «Ver inactivas») y «Cadena reactivada.» | |
| 10.23 | **[Ventas 2]** (sin `sales.chain`) y **[Consulta]** abren Listas → Cadenas. | — | Ven las cadenas y su ficha en solo lectura: **no** ven «+ Nueva cadena», «Desactivar», «Agregar clientes» ni «Agregar por nombre». | |
| 10.24 | **[Todos los pasos nuevos]** Revisa idioma, tema y ancho: lista y ficha de cadenas, alta por nombre, filtro en Clientes, «Por cadena». | — | Todo traducido; las filas de la lista no pasan de unos 56 px; la ficha no se desborda; sin scroll horizontal a 360 px. | |

---

## Libreto 11 — Lote 246: compras con plantilla del usuario y órdenes de compra a QuickBooks

**Objetivo:** (a) importar órdenes de compra con una **plantilla que define el usuario** (qué columna es cada dato), con las reglas de bloqueo; (b) **exportar las órdenes de compra a QuickBooks** (archivo IIF de tipo `PURCHORD`) y marcar si QuickBooks las recibió.
**Pantalla:** **Contabilidad → Compras**; plantillas en el importador (o en **Sistema → Plantillas → «Órdenes de compra»** si tienes el módulo Integraciones).
**Quién:** [Administrador] (`purchasing.manage`, `purchasing.quickbooks`). [Consulta] para permisos.
**Datos:** `docs/pruebas/datos-libreto/compras-plantilla-PRUEBA.csv` (validado contra el importador): texto con **punto y coma** como separador, **sin encabezado**, 7 filas; cada fila: número de documento; SKU; cantidad; costo unitario; fecha de la orden (`AAAA-MM-DD`, aquí 2026-11-30; no hace falta cambiarla). El proveedor **no viene en el archivo**: es el valor fijo `PRUEBA-PROVEEDOR 1` de la plantilla. Contiene cinco documentos:
- **PRUEBA-PL-001**: `PRUEBA-A` × 20 a 2.00 y `PRUEBA-B` × 10 a 3.00, fecha 2026-11-30 (**total 70.00**; buena).
- **PRUEBA-PL-002**: `PRUEBA-NOEXISTE` × 5 a 1.00 (producto que no existe: **bloqueada**).
- **PRUEBA-PL-003**: `PRUEBA-C` × 4 a 1.00 y `PRUEBA-C` × 6 a 1.50 (mismo producto con costos distintos: **bloqueada**).
- **PRUEBA-PL-004**: `PRUEBA-C` × 3 a 1.00 con la fecha `abc` (**bloqueada** por fecha ilegible).
- **PRUEBA-PL-005**: `PRUEBA-C` × 8 a 1.00, fecha 2026-11-30 (**total 8.00**; buena).

| # | Quién y qué hace | Con qué datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 11.1 | **[Administrador]** **Contabilidad → Compras** → «Importar» → **«Origen del archivo»** = **«Plantilla (la del usuario)»**. | — | Aparecen el selector «Plantilla», los botones «Nueva plantilla» y «Editar», y la ayuda del origen. Si no hay plantillas: «Todavía no hay plantillas de órdenes de compra.» | |
| 11.2 | **[Administrador]** Pulsa **«Nueva plantilla»**. | — | Ventana **«Nueva plantilla de importación de órdenes de compra»** (no habla de envíos ni de consignatarios). Pide Nombre, «Delimitador», la casilla «La primera fila es el encabezado», la tabla de columnas («Campo destino») y «Valores por defecto». | |
| 11.3 | **[Administrador]** Negativo 1: ponle nombre y **guarda sin columnas**. | Nombre `PRUEBA-Plantilla compras` | «Indique al menos una columna.» **(HTTP 400)**. | |
| 11.4 | **[Administrador]** Negativo 2: deja **solo** la columna 2 = «SKU» y guarda. | Columna 2 = SKU | «La plantilla debe incluir la columna documentNumber.» **(HTTP 400)** (muestra de una en una, en el orden documentNumber, sku, quantity, proveedor). | |
| 11.5 | **[Administrador]** Negativo 3: deja solo la columna 1 = «Número de documento» y guarda. | Columna 1 | «La plantilla debe incluir la columna sku.» **(HTTP 400)**. | |
| 11.6 | **[Administrador]** Negativo 4: columnas 1 = «Número de documento» y 2 = «SKU» y guarda. | — | «La plantilla debe incluir la columna quantity.» **(HTTP 400)**. | |
| 11.7 | **[Administrador]** Negativo 5: agrega 3 = «Cantidad» y guarda (sin proveedor). | — | «La plantilla debe indicar el proveedor: en la columna supplier o como valor fijo.» **(HTTP 400)**. | |
| 11.8 | **[Administrador]** Negativo 6: pon el **Delimitador** `;;` (dos caracteres). | `;;` | «El delimitador debe ser un solo carácter (p. ej. ',' o ';'), distinto de comilla y salto de línea.» **(HTTP 400)**. | |
| 11.9 | **[Administrador]** Define la plantilla completa: **Delimitador `;`**, **desmarca** «La primera fila es el encabezado», columnas **1 = Número de documento, 2 = SKU, 3 = Cantidad, 4 = Costo unitario, 5 = Fecha de la orden**, y en «Valores por defecto» pon el proveedor **`PRUEBA-PROVEEDOR 1`**. Guarda. | Ver arriba | Se guarda y la plantilla queda **elegida** en el importador. | |
| 11.10 | **[Administrador]** Negativo 7: crea otra plantilla con el **mismo nombre** (`prueba-plantilla compras`). | — | «Ya existe una plantilla de importación con ese nombre.» **(HTTP 409)**. Cancela. | |
| 11.11 | **[Administrador]** En el importador pon **«Estatus de las órdenes importadas»** = «Completada (enviada, lista para recibir)», el almacén de Advance Solutions, y elige `compras-plantilla-PRUEBA.csv`. Pulsa **«Revisar»**. | El archivo | Resumen «5 órdenes en el archivo: 2 listas, 3 bloqueadas, 0 ya importadas, 0 omitidas.» Las dos buenas con «Lista». | |
| 11.12 | **[Administrador]** Lee el «Detalle» de las tres bloqueadas. | — | PL-002: «Falta el producto PRUEBA-NOEXISTE: dé de alta el producto con ese SKU y vuelva a importar.» PL-003: «El producto PRUEBA-C viene en varias líneas de la orden con costos distintos (1, 1.5); corrija el archivo para que todas lleven el mismo costo.» (los costos salen exactamente como «1, 1.5», sin ceros de más). PL-004: «La fecha «abc» (orderDate) no es válida: use AAAA-MM-DD o MM/DD/AAAA.» | |
| 11.13 | **[Administrador]** Pulsa **«Importar 2»**. | — | «2 órdenes de compra importadas.» Anota los PO-… como **T1** (PL-001) y **T2** (PL-005). Las notas de la orden dicen «Importada con la plantilla «PRUEBA-Plantilla compras» PRUEBA-PL-001.» seguida de una marca entre corchetes. | |
| 11.14 | **[Administrador]** Importa el mismo archivo otra vez (revisar). | — | Las dos buenas salen **«Ya importada»** («Ya se importó antes (orden de compra PO-…); no se vuelve a crear.»). Cancela. | |
| 11.15 | **[Administrador]** Mira la lista de **Compras**. | — | Hay dos columnas nuevas: **«Origen»** y **«QuickBooks»**, y dos filtros con esos nombres. T1 y T2 dicen Origen **«Excel / archivo»** y QuickBooks **«Por pasar»**. Q1 y Q2 (libreto 2) dicen Origen **«QuickBooks»** y estado **«Vino de QuickBooks»**. | |
| 11.16 | **[Administrador]** Pulsa el botón **«QuickBooks»** de la lista. | — | Ventana **«Pasar órdenes de compra a QuickBooks»** con T1 y T2 (Fecha, Número, Proveedor, Total 70.00 y 8.00, «Nuevo en QuickBooks» y «Archivo»). **Chips de «Nuevo en QuickBooks»:** `PRUEBA-PROVEEDOR 1` **no** es proveedor nuevo si lo importaste en el libreto 2 con su nombre exacto (Teikem lo marca como ya mandado a QuickBooks), así que no sale el chip «Proveedor nuevo»; los productos salen como «{n} productos nuevos» **solo si QuickBooks todavía no los tiene**: si en 6.18 marcaste «Sí, ya están» la factura de V1 (que lleva `PRUEBA-A`, `PRUEBA-B` y `PRUEBA-C`), T1 y T2 **no** traen ningún chip de nuevo; si no la marcaste, T1 dice «2 productos nuevos» y T2 «1 productos nuevos» (`PRUEBA-NUEVO` no está en T2, que lleva solo `PRUEBA-C`). **Q1 y Q2 no aparecen** (vinieron de QuickBooks: nunca se exportan). Arriba: buscador, «Todas las de la vista (2)», «Marcar todas» y **«Incluir proveedores y productos nuevos»** (encendido). | |
| 11.17 | **[Administrador]** Pulsa **«ver datos»** en T1. | — | «Datos nuevos de la orden PO-…»: el proveedor nuevo (Nombre en QuickBooks, Contacto, Teléfono, Correo, Término de pago) y los productos nuevos (Ítem en QuickBooks, Descripción, Costo); o «Esta orden no trae nada nuevo.» Cierra. | |
| 11.18 | **[Administrador]** Pulsa **«Exportar 2»**. | — | Se baja `teikem-quickbooks-compras-AAAAMMDD-HHmm.iif`. Aviso «Archivo teikem-quickbooks-compras-… descargado.» La ventana cambia a **«¿Ya las importaste en QuickBooks? (2)»** con «2 órdenes por 78.00 …», la ayuda «Importe el archivo en QuickBooks (Archivo → Utilidades → Importar → Archivos IIF) y conteste. Solo las marcadas cuentan; las desmarcadas no cambian.» y la lista de las órdenes con casillas. **Aquí no se marca nada.** | |
| 11.19 | **[Equipo técnico / Oficina]** Abre el `.iif` en un editor de texto. | — | Texto con columnas separadas por **tabulador**, fechas `MM/DD/AAAA`. **Estructura exacta, en este orden** (cada bloque solo sale si trae algo y la casilla «Incluir proveedores y productos nuevos» está marcada): **(a)** `!INVITEM` (`NAME, INVITEMTYPE, DESC, PURCHASEDESC, ACCNT, ASSETACCNT, COGSACCNT, PRICE, COST, TAXABLE`) y un renglón `INVITEM` por producto nuevo (por ejemplo `PRUEBA-A`, tipo `INVENTORY`, cuentas `Sales` / `Inventory Asset` / `Cost of Goods Sold`, precio `5.00`, costo `2.00`, `Y`); **(b)** `!VEND` (`NAME, COMPANYNAME, CONT1, PHONE1, EMAIL, TERMS, NOTE`) y un renglón `VEND` por proveedor nuevo (con `PRUEBA-PROVEEDOR 1` ya importado en el libreto 2 **no sale este bloque**); **(c)** los encabezados fijos `!TRNS` (`TRNSID, TRNSTYPE, DATE, ACCNT, NAME, AMOUNT, DOCNUM, MEMO, CLEAR, TOPRINT, DUEDATE`), `!SPL` (`SPLID, TRNSTYPE, DATE, ACCNT, NAME, AMOUNT, DOCNUM, MEMO, CLEAR, QNTY, PRICE, INVITEM`) y `!ENDTRNS`; **(d)** por cada orden: un `TRNS` de tipo **`PURCHORD`**, cuenta **`Purchase Orders`**, proveedor `PRUEBA-PROVEEDOR 1`, **monto NEGATIVO** (T1: `-70.00`), `DOCNUM` = el PO-… de T1, `MEMO` = las notas de la orden sin la marca entre corchetes (T1: «Importada con la plantilla «PRUEBA-Plantilla compras» PRUEBA-PL-001.»), `CLEAR` `N`, `TOPRINT` `N` y `DUEDATE` = la fecha esperada (**vacía** en T1 y T2: la plantilla no trae fecha esperada); luego **un `SPL` por línea con monto POSITIVO**, cuenta `Inventory Asset`, memo = el nombre del producto, `QNTY` = cantidad, `PRICE` = costo e `INVITEM` = el SKU (T1: `SPL` 40.00, cantidad `20`, precio `2.00`, `PRUEBA-A`; `SPL` 30.00, cantidad `10`, precio `3.00`, `PRUEBA-B`); y `ENDTRNS`. **Cada orden suma 0.00** (−70.00 + 40.00 + 30.00). Los kits no se desglosan. La moneda no viaja. Si ves otro signo, otra cuenta o fecha, anótalo: **es lo que falta validar con QuickBooks (anexo F)**. | |
| 11.20 | **[Oficina — paso manual externo, en QuickBooks Desktop de PRUEBA]** Importa el archivo: **Archivo › Utilidades › Importar › Archivos IIF…**. | El `.iif` | Anota **el resultado exacto**: si QuickBooks lo aceptó, si las órdenes de compra aparecen con el proveedor y las líneas correctas, los totales y la fecha de entrega, o el texto de cualquier error. **Este paso está PENDIENTE de validar contra el archivo de empresa de QuickBooks de Solutions**: tu resultado es la información que falta. Si no hay QuickBooks de prueba: «no se hizo». | |
| 11.21 | **[Administrador]** Pulsa **«Todavía no»**. | — | Se cierra la pregunta sin cambiar nada. T1 y T2 muestran «Archivo del {fecha}» «por {tu nombre}» y el chip **«Exportada, por confirmar»**. | |
| 11.22 | **[Administrador]** Pulsa «QuickBooks» otra vez y exporta de nuevo. | — | Aviso «2 de estas ya salieron en un archivo (la última vez el {fecha}). Si ya las importó, confírmelas o márquelas; si no, exportarlas otra vez las repite en QuickBooks.» | |
| 11.23 | **[Administrador]** En la pregunta **desmarca T2** y pulsa **«Sí, ya están (1)»**. | — | T1 queda con el chip **«En QuickBooks»**; T2 sigue «Exportada, por confirmar» (las desmarcadas no cambian). | |
| 11.24 | **[Administrador]** Abre la ficha de **T2** y pulsa **«No pasó»**. | — | Aviso «La orden PO-… vuelve a «por pasar».» T2 vuelve a «Por pasar» y **pierde** la fecha del archivo. | |
| 11.25 | **[Administrador]** Abre la ficha de **T1** (en QuickBooks). | — | Franja con el origen y «Marcada el {fecha} por {persona}» y el botón **«Quitar la marca»**. No ofrece exportar de nuevo. (La ficha también avisa que editarla o cancelarla aquí no cambia nada en QuickBooks.) | |
| 11.26 | **[Administrador]** Pulsa **«Quitar la marca»** y confirma. | — | Aviso «Se quitó la marca de la orden PO-…». T1 vuelve a «Exportada, por confirmar» (porque salió en un archivo). Vuelve a ponerla con «Sí, ya está». | |
| 11.27 | **[Equipo técnico]** Negativos por API (con el token del Administrador): (a) exportar T1 estando «En QuickBooks»; (b) marcar o exportar Q1 (vino de QuickBooks); (c) confirmar con «Sí, ya están» una orden que nunca salió en un archivo. | — | (a) «La orden de compra PO-… ya está en QuickBooks; para volver a exportarla, quítele la marca.» **(HTTP 409)**. (b) «La orden de compra PO-… vino de QuickBooks: no se exporta ni se marca.» **(HTTP 422)**. (c) «La orden de compra PO-… no ha salido en ningún archivo de QuickBooks; para marcarla a mano use «Marcar como en QuickBooks».» **(HTTP 422)**. | |
| 11.28 | **[Administrador]** **Sistema → Ajustes de la compañía → Operación → QuickBooks**, campo **«Cuenta de órdenes de compra»**. Mira el valor y prueba un nombre de 160 letras. | 160 veces `a` | Por omisión dice «Purchase Orders». Con 160 caracteres: «El nombre de una cuenta de QuickBooks no puede pasar de 159 caracteres.» **(HTTP 400)**. Deja el valor original. | |
| 11.29 | **[Consulta]** Abre Compras. | — | Ve la lista, pero **no** ve «Importar», «Nueva orden de compra» ni el botón «QuickBooks». Por API, exportar da **HTTP 403 sin mensaje** (el permiso lo exige el propio endpoint y el servidor corta antes de entrar a la acción). | |
| 11.30 | **[Todos los pasos nuevos]** Revisa idioma, tema y ancho: lista de Compras con sus columnas nuevas, ventana de plantilla y ventana «QuickBooks». | — | Todo traducido (los títulos de la plantilla hablan de órdenes de compra); legible en oscuro; sin scroll horizontal a 360 px. | |

---

## Libreto 12 — Lote 247: precios especiales y ofertas por cliente y por cadena

**Objetivo:** comprobar que un cliente o una cadena pueden tener un precio especial con vigencia; que **gana el precio más bajo** venga de donde venga; el aviso cuando el especial sale más caro que la lista general; las cajas «Incluir» y «Excluir» de las ofertas; y que el pedido guiado muestra de dónde sale cada precio.
**Pantalla:** ficha del cliente y ficha de la cadena (panel «Precios especiales»); **Contabilidad → Precios y ofertas**; pedido guiado.
**Quién:** [Supervisor de ventas] (`sales.pricelist`, `sales.chain`). [Ventas 2] y [Consulta] (solo `sales.view`) para permisos.
**Regla:** el servidor compara el precio del cliente, el de su cadena, la oferta y la lista general, y cobra **el más bajo**. A igual precio, prefiere cliente, cadena, oferta, lista general. El precio de venta del producto solo se usa si ninguno de los cuatro trae el producto. **No existe una pantalla propia de "precios especiales por vencer"**: se ven con el chip «Vence en N d» (cuando faltan 14 días o menos) y llegan por el aviso «Precio especial por vencer» (libreto 13, paso 13.25). Si ves una pantalla con ese nombre, anótalo.
**Datos:** lista general `PRUEBA-LISTA GENERAL` con `PRUEBA-A` a **10.00** y `PRUEBA-B` a **14.00**; `PRUEBA-CADENA A` (con `PRUEBA-FARM 1`, `2` y `3`, libreto 10).

| # | Quién y qué hace | Con qué datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 12.1 | **[Supervisor de ventas]** **Contabilidad → Precios y ofertas → «Nueva lista de precios»**: nombre `PRUEBA-LISTA GENERAL`, «Vigente desde» hoy, sin «Hasta», casilla **«Aplica a todos los clientes»** marcada. **«Crear lista»**. | Ver arriba | La lista queda en **borrador**. | |
| 12.2 | **[Supervisor de ventas]** En sus «Renglones» agrega `PRUEBA-A` a 10.00 y `PRUEBA-B` a 14.00; pulsa **«Publicar»**. | Ver arriba | La lista pasa a «Vigente». | |
| 12.3 | **[Supervisor de ventas]** **Listas → Cadenas** → `PRUEBA-CADENA A` → panel **«Precios especiales»**. | — | Título «Precios especiales» con la ayuda «El precio es antes del IVU. Las exenciones del cliente se aplican después, sobre el precio que se cobra.» Arriba una fila para agregar: «Producto o kit», «Precio», «Desde» (hoy) y «Hasta» (opcional) y el botón **«Agregar precio especial»**. Sin precios: «Sin precios especiales». | |
| 12.4 | **[Supervisor de ventas]** Agrega: producto `PRUEBA-A`, precio **8**, «Desde» hoy, sin «Hasta». | `PRUEBA-A`, 8.00 | Aviso «Precio especial agregado.» La fila sale con estado **«Vigente»**, «Lista general» 10.00 y **«Se cobra hoy»** con el chip **«Cadena PRUEBA-CADENA A»** (8.00). | |
| 12.5 | **[Supervisor de ventas]** Agrega `PRUEBA-B` a **15** (más caro que la lista general de 14.00). | `PRUEBA-B`, 15.00 | La fila trae un chip de aviso («Más caro que la lista general») y debajo un recuadro **«Avisos de precios especiales»**: «Precio especial más caro que la lista general: PRUEBA-B a $15.00 y en la lista general a $14.00. Se cobra el más bajo; corrija el precio especial.» Su «Se cobra hoy» dice **«Lista general»** (14.00). **Déjalo así hasta el paso 12.13.** | |
| 12.6 | **[Supervisor de ventas]** Negativos de alta: (a) «Desde» **anteayer** y «Hasta» **ayer** (las dos fechas ya pasaron); (b) precio **0**; (c) agrega otra vez `PRUEBA-A` a 9 con las **mismas fechas** que el de 12.4, y después con una «Desde» **distinta** (dentro de 5 días, sin «Hasta»). | (a) anteayer y ayer; (b) 0; (c) `PRUEBA-A` 9: primero con las mismas fechas, luego con «Desde» dentro de 5 días | (a) «La fecha «hasta» ya pasó: un precio especial nuevo tiene que valer hoy o después.» (la pantalla; **HTTP 400** del servidor). Ojo: si «Desde» fuera hoy y «Hasta» ayer, el servidor dice en cambio «La fecha «hasta» no puede ser anterior a la fecha «desde».» (**HTTP 400**); el texto «…ya pasó…» sale solo si las dos fechas ya pasaron; (b) «Escriba un precio mayor que cero (hasta 4 decimales).» (la pantalla; servidor: «El precio especial debe ser mayor que cero (hasta 4 decimales).» **HTTP 400**); (c) con las **mismas fechas** **no es un error**: responde 200 y **cambia el precio** de `PRUEBA-A` (8.00 → 9.00; «mismo producto, mismo dueño, mismas fechas»): **devuélvelo a 8.00** antes de seguir. Con fechas **distintas que se cruzan** (el de 12.4 no tiene «Hasta» y el nuevo empieza dentro de 5 días): «La lista se cruza con «…» en las mismas fechas y para los mismos clientes o cadenas en: PRUEBA-A. Cambie las fechas o quite esos productos de una de las dos.» **(HTTP 409)**. | |
| 12.7 | **[Supervisor de ventas]** **Listas → Clientes y contratos** → `PRUEBA-FARM 1` → panel **«Precios especiales»**. | — | Debajo de los propios, un bloque **«De su cadena «PRUEBA-CADENA A»»** en **solo lectura** con los precios de la cadena y el enlace «Abrir la cadena»; ayuda: «Solo lectura: se cambian en la ficha de la cadena. Un precio propio más bajo gana sobre el de la cadena.» También «Listas de precios que lo incluyen» (si hay). | |
| 12.8 | **[Supervisor de ventas]** Agrega al cliente un precio propio de `PRUEBA-A` a **7.50**. | 7.50 | «Se cobra hoy» = **«Precio especial»** (7.50). | |
| 12.9 | **[Supervisor de ventas]** Con el lápiz **«Cambiar precio»**, sube el de `PRUEBA-A` del cliente a **9.00**. | 9.00 | «Se cobra hoy» pasa a **«Cadena PRUEBA-CADENA A»** (8.00): **el precio del cliente no gana solo por ser del cliente; gana el más bajo.** Devuélvelo a **7.50**. | |
| 12.10 | **[Supervisor de ventas]** Pedido guiado para `PRUEBA-FARM 1` (**Contabilidad → Ventas → «Con asistente»**, pasos 1 y 2 de 4.2 a 4.5): en la pestaña «PRUEBA» mira `PRUEBA-A` y `PRUEBA-B`. | — | `PRUEBA-A` a **7.50** con el chip **«Precio especial»**. `PRUEBA-B` a **14.00** (lista general, sin chip) y un **aviso** «El precio especial «Precio especial — PRUEBA-CADENA A (desde el …, sin fecha de fin)» pone PRUEBA-B a $15.00, más caro que la lista general ($14.00): se aplica el de la lista general. Corrija el precio especial.» | |
| 12.11 | **[Supervisor de ventas]** Agrega 1 unidad de `PRUEBA-A` y 1 de `PRUEBA-B`, pulsa «Siguiente» hasta el paso 3 y pulsa **«Salir a Órdenes de venta»**. Abre ese borrador desde la lista. | — | Ventana «Orden OV-… (borrador)» (anota V6). Cada línea muestra su **origen**: `PRUEBA-A` «Precio especial» y `PRUEBA-B` sin chip (lista general); junto a `PRUEBA-B` sale el aviso de precio más caro. | |
| 12.12 | **[Supervisor de ventas]** Con el cliente `PRUEBA-FARM 2` (sin precio propio) repite el pedido guiado hasta los productos. | — | `PRUEBA-A` a **8.00** con el chip **«Cadena PRUEBA-CADENA A»**. Con `PRUEBA-SIN CADENA 1`: `PRUEBA-A` a 10.00 y `PRUEBA-B` a 14.00, sin chip. | |
| 12.13 | **[Supervisor de ventas]** Ahora **corrige** el precio especial de `PRUEBA-B` de la cadena a **13** (lápiz «Cambiar precio»). | 13.00 | Desaparece el aviso; «Se cobra hoy» de `PRUEBA-B` dice «Cadena PRUEBA-CADENA A» (13.00). Abre V6 de nuevo: **conserva el origen que tenía** (borrador: no se recotiza solo). | |
| 12.14 | **[Supervisor de ventas]** **Contabilidad → Precios y ofertas**. | — | Las listas «Precio especial de …» **no salen** por omisión. Activa **«Ver también los precios especiales»**: salen con el chip «Precio especial de PRUEBA-CADENA A» y «Precio especial de PRUEBA-FARM 1». | |
| 12.15 | **[Supervisor de ventas]** Abre la lista «Precio especial de PRUEBA-CADENA A». | — | Nombre y fechas **bloqueados**, con la nota «Esta lista es el precio especial de «PRUEBA-CADENA A»: su nombre, fechas y a quién aplica se cambian en «Precios especiales» de su ficha. Aquí puede cambiar precios, publicar o desactivar.» y el enlace «Abrir la ficha». | |
| 12.16 | **[Supervisor de ventas]** Vigencia por vencer: en la ficha de `PRUEBA-FARM 2` agrega `PRUEBA-A` a **7.00** con «Hasta» = **hoy + 10 días**. | 7.00, hasta hoy+10 | La fila sale «Vigente» y su fecha «hasta» en **ámbar** con **«Vence en 10 d»**. (Cuando faltan 14 días o menos, se resalta.) Activa **«Ver también los vencidos»** y confirma que no cambia lo vigente. | |
| 12.17 | **[Supervisor de ventas]** **Contabilidad → Precios y ofertas → «Nueva oferta»** `PRUEBA-OFERTA INCL` (todos), con un renglón de **producto** `PRUEBA-C` a **2.00**. En «A quién aplica» pon en **«Incluir»** al cliente `PRUEBA-FARM 2`. | — | Chip **«Solo escogidos: 1»**. La caja «Excluir» queda deshabilitada: «Quite lo escogido en la otra caja para usar esta.» (y «Esta oferta es solo para los escogidos y no se queda sin ellos: …»). | |
| 12.18 | **[Supervisor de ventas]** Mira el único cliente de «Incluir». | — | **No tiene la × para quitarlo** y la ventana dice «Una oferta «solo para» los escogidos necesita al menos un cliente o una cadena: agregue otro antes de quitar el último, o desactive la oferta.» (por API quitar al último da **HTTP 409** con ese texto). | |
| 12.19 | **[Supervisor de ventas]** Pulsa **«Agregar una cadena»** y escoge `PRUEBA-CADENA OTRA`; luego quita a `PRUEBA-FARM 2`. | — | Ahora sí se puede quitar (hay otro): la oferta queda «Solo escogidos: 1» con la cadena. Pedido guiado de `PRUEBA-OTRA 1` (cadena OTRA): `PRUEBA-C` a **2.00** con el chip «Oferta «PRUEBA-OFERTA INCL»». Con `PRUEBA-FARM 1`: `PRUEBA-C` a 3.00 (la oferta no le aplica). | |
| 12.20 | **[Supervisor de ventas]** Crea `PRUEBA-OFERTA EXCL` (todos) con `PRUEBA-C` a **2.50**; en **«Excluir»** agrega al cliente `PRUEBA-FARM 1`. Luego quita a `PRUEBA-FARM 1` (el último de «Excluir»). | — | Chip «Todos menos 1». Al quitar al último: diálogo «¿Quitar el último?» «La oferta quedará para todos los clientes.» con el botón «Dejarla para todos». Al confirmar queda para todos. | |
| 12.21 | **[Supervisor de ventas]** **Desactiva** `PRUEBA-OFERTA INCL` y `PRUEBA-OFERTA EXCL` (limpieza). | — | Dejan de aplicarse. | |
| 12.22 | **[Supervisor de ventas]** Desactivar una cadena con precios: abre `PRUEBA-CADENA VACIA` (libreto 10), agrégale un precio especial de `PRUEBA-A` a 8 y pulsa **«Desactivar»**. | — | «La cadena tiene precios especiales u ofertas publicados y vigentes (1 listas de precios y 0 ofertas): quítela de ellos antes de desactivarla.» **(HTTP 409)**. Quita el precio (papelera «Quitar»: «¿Quitar el precio especial?») y vuelve a desactivar: «Cadena desactivada.» | |
| 12.23 | **[Ventas 2]** y **[Consulta]** abren la ficha de `PRUEBA-FARM 1` → «Precios especiales». | — | Ven el panel y los precios, pero **no** los controles «Agregar precio especial», «Cambiar precio» ni «Quitar». Por API, agregar da **HTTP 403 sin mensaje** (el permiso `sales.pricelist` lo exige el propio endpoint). En el menú Contabilidad no ven «Precios y ofertas». | |
| 12.24 | **[Todos los pasos nuevos]** Idioma, tema y ancho: panel «Precios especiales» (cliente y cadena), «Precios y ofertas» y el pedido guiado. Con la interfaz en **inglés** mira el aviso de 12.10 (repite 12.5 un momento). | — | En inglés el aviso, el nombre de la lista dedicada («Special price — …») y la vigencia salen en inglés y con fechas mes/día/año; a 360 px las filas del panel pasan a **tarjetas** y no hay scroll horizontal. | |

---

## Libreto 13 — Lote 248: documentos con vigencia, exención de IVU atada a su certificado y avisos de vencimiento

**Objetivo:** subir documentos del cliente con número y vigencia; aplicar la exención de IVU **respaldada por su certificado** (estatal, municipal o total); la exención de producto por **temporada**; el aviso al vender; los avisos de vencimiento (umbrales y destinatarios) y la lista «Documentos por vencer».
**Pantalla:** ficha del cliente («Documentos del cliente», «Impuestos», «Avisos al cliente»); **Contabilidad → Impuestos**; **Listas → Documentos por vencer**; **Sistema → Ajustes de la compañía → Operación → «Avisos de vencimiento»**.
**Quién:** [Administrador] (`clients.update`, `tax.manage`, `admin.tenant`, `notifications.manage`, `jobs.manage`). [Editor de clientes] (sin `tax.manage`) y [Consulta] para permisos.
**Datos:** cliente `PRUEBA-FARM 1` (y `PRUEBA-FARM 2` como cliente sin exención); `cert-estatal-PRUEBA.pdf`, `cert-municipal-PRUEBA.pdf`; producto `PRUEBA-TEMPORADA` (lo creas en 13.19: precio de venta 10.00, gravable). Tasas: estatal 10.5 % y municipal 1 %. **Fórmulas** (línea de 100.00): sin exención 11.50; con exención **estatal** (solo paga el municipal) 1.00; con exención **municipal** (solo paga el estatal) 10.50; con exención **total** o con las dos certificadas 0.00. Si tus tasas son otras, recalcula igual: el IVU es la base por la tasa que **no** está exenta.
**Pendiente de confirmar con el contador:** qué certificados eximen exactamente el IVU estatal (el tipo de documento no fija el alcance: lo escoge quien aplica la exención). Ver anexo F.

| # | Quién y qué hace | Con qué datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 13.1 | **[Administrador]** **Sistema → Listas de valores → «Tipos de documento del cliente»**. | — | Los tres «Certificado de exención de IVU» (estatal, municipal y total (estatal y municipal)) tienen encendidas las marcas **«Lleva vigencia»** y **«Es de impuestos»**. El «Certificado de revendedor» solo tiene «Es de impuestos». El «Registro de comerciante» y «Otro» no tienen ninguna. | |
| 13.2 | **[Administrador]** Ficha de `PRUEBA-FARM 1` → panel **«Documentos del cliente»** → sube un documento: Tipo «Certificado de exención de IVU estatal», archivo, Número `PRUEBA-E-001`, «Desde» hoy y **«Hasta» vacío**; **«Subir documento»**. | `cert-estatal-PRUEBA.pdf` | El campo «Hasta» dice **«Hasta (obligatorio)»** con la ayuda «Este tipo de documento lleva vigencia: escriba la fecha «hasta».» Al subir sin fecha: «Este tipo de documento lleva vigencia: escriba la fecha «hasta».» **(HTTP 400)**. | |
| 13.3 | **[Administrador]** Pon «Hasta» = **hoy + 10 días** y sube. | Hasta hoy+10 | Aviso «Documento subido.» La fila muestra el tipo, el número, «Fechas (desde → hasta)», los días («en 10 días») y el estado **«Por vencer»**. Aparece la pregunta **«¿Aplicar la exención de IVU?»**: «… es un certificado de impuestos. ¿Quiere aplicar la exención de IVU a este cliente con este documento?» Los botones son **«Cancelar»** (el «no») y **«Sí, aplicar»**. | |
| 13.4 | **[Administrador]** Pulsa **«Sí, aplicar»**. | — | Ventana «Aplicar la exención de IVU» con «Documento que respalda la exención» (número y «hasta …»). Elige «Aplica a» = **«Solo estos componentes»** y marca el componente **estatal**. Ayuda: «Al cliente se le deja de cobrar solo lo marcado; el resto de la tasa se cobra.» Pulsa **«Aplicar exención»**: «Exención aplicada.» | |
| 13.5 | **[Administrador]** Mira «Documentos del cliente» y el panel **«Impuestos»**. | — | El documento muestra la marca **«Respalda exención»**. «Impuestos» dice «1 exención(es) vigente(s)» con el documento; su número y su vigencia son los del documento. | |
| 13.6 | **[Administrador]** Negativo: pulsa «Quitar» (papelera) en ese documento y confirma. | — | «Este documento respalda una exención de IVU vigente: dé de baja la exención en Impuestos antes de quitarlo.» **(HTTP 409)**. El documento sigue. | |
| 13.7 | **[Editor de clientes]** Abre el mismo documento, «Editar», y cambia el «Hasta». | Hasta hoy+25 | «Este documento respalda una exención de IVU: cambiar su número o su vigencia exige el permiso de impuestos (tax.manage).» **(HTTP 403)**. | |
| 13.8 | **[Administrador]** Repite el cambio: «Hasta» = **hoy + 25 días**; «Guardar». | Hasta hoy+25 | «Documento actualizado.» En el panel «Impuestos» la exención **toma las fechas nuevas** (hoy+25). | |
| 13.9 | **[Administrador]** **Contabilidad → Impuestos → «Simulador»**: cliente `PRUEBA-FARM 2` (sin exención), una línea «Venta de producto (gravable)» con monto `100`; **«Calcular»**. | `PRUEBA-FARM 2`, 100 | «Resultado»: impuesto **11.50**. | |
| 13.10 | **[Administrador]** Repite con el cliente `PRUEBA-FARM 1`. | `PRUEBA-FARM 1`, 100 | Impuesto **1.00**: sale una línea «…: exento (certificado PRUEBA-E-001)» para el componente estatal y se cobra solo el municipal. | |
| 13.11 | **[Administrador]** **Impuestos → «Exenciones»**. | — | Tabla «Exenciones de clientes» con la columna «Documento» y la exención de `PRUEBA-FARM 1` en «Vigente». Una exención de antes (si hay) sale con el chip **«Falta el documento»** y la acción **«Vincular documento»**. | |
| 13.12 | **[Administrador]** En la ficha de `PRUEBA-FARM 1` → «Impuestos» → **«Nueva exención»** (captura única): archivo `cert-municipal-PRUEBA.pdf`, tipo «Certificado de exención de IVU municipal», número `PRUEBA-M-001`, «Vale desde» **anteayer**, **«Vale hasta» = ayer** (las dos fechas ya pasaron). | `cert-municipal-PRUEBA.pdf`, desde anteayer, hasta ayer | «La fecha «hasta» ya pasó: la exención nacería vencida.» **(HTTP 400)**. (Si «Vale desde» fuera hoy y «Vale hasta» ayer, el servidor diría «La fecha «hasta» no puede ser anterior a la fecha «desde».» **(HTTP 400)**.) No queda documento ni exención. | |
| 13.13 | **[Administrador]** Corrige: «Vale hasta» = **hoy + 60 días**, «Aplica a» = «Solo estos componentes» → **municipal**. | Hasta hoy+60 | «Exención aplicada.» Ahora el cliente tiene **dos** exenciones (estatal y municipal) y dos documentos con «Respalda exención». | |
| 13.14 | **[Administrador]** Repite el simulador con `PRUEBA-FARM 1` y 100. | 100 | Impuesto **0.00** (las dos exenciones juntas cubren todo). | |
| 13.15 | **[Administrador]** **Impuestos → «Exenciones»**: «Dar de baja» la exención **municipal**; luego quita el documento municipal en «Documentos del cliente». | — | «Exención dada de baja.» y después el documento se quita («Documento quitado.») sin error. El simulador vuelve a dar **1.00**. | |
| 13.15b | **[Administrador]** Certificado **total**: en la ficha de `PRUEBA-FARM 2` sube `cert-total-PRUEBA.pdf` (tipo «Certificado de exención de IVU total (estatal y municipal)», número `PRUEBA-T-001`, «Hasta» hoy + 90 días), contesta «Sí, aplicar» y deja «Aplica a» = **«Todo el impuesto»**. Luego el simulador con `PRUEBA-FARM 2` y 100. | `cert-total-PRUEBA.pdf` | «Exención aplicada.» Simulador: impuesto **0.00** (motivo de exención del cliente). | |
| 13.16 | **[Administrador]** Aviso al vender: pedido guiado con `PRUEBA-FARM 1` (paso 1, «Buscar cliente»). | — | Aparece «Exención de IVU:» con «El certificado de exención de IVU de este cliente vence el {fecha} (en 25 días): después se cobrará el IVU.» (porque vence dentro del primer aviso, 30 días). **No bloquea nada**: sigue el pedido. El mismo aviso sale en el resumen y en la ventana de la orden. Con `PRUEBA-FARM 2` no hay aviso. | |
| 13.17 | **[Administrador]** **Impuestos → «Exención por temporada»**. | — | Pestaña «Exención por temporada» con la lista de períodos («No hay períodos de exención.» si no hay), «Ver los dados de baja» y **«Nuevo período»**. | |
| 13.18 | **[Administrador]** Negativos del período: (a) guarda sin nombre; (b) alcance «Categorías o productos escogidos» sin escoger nada; (c) «Vale hasta» ayer. | (a) vacío; (b) sin selección; (c) ayer | (a) «Escriba el nombre del período de exención.» **(HTTP 400)**; (b) «Escoja al menos una categoría o un producto.» **(HTTP 400)**; (c) «La fecha final no puede quedar antes de hoy.» **(HTTP 400)**. | |
| 13.19 | **[Administrador]** Crea el producto `PRUEBA-TEMPORADA` (libreto 1, «Nuevo producto»: nombre `PRUEBA TEMPORADA`, costo 4.00, precio de venta 10.00, «Gravable»). | — | «Producto creado.» | |
| 13.20 | **[Administrador]** «Nuevo período»: nombre `PRUEBA-TEMPORADA`, «Motivo» `Orden administrativa de prueba`, desde hoy hasta mañana, «Productos» = **«Categorías o productos escogidos»** y escoge **`PRUEBA-TEMPORADA`** (aparece en «Lo escogido»). Guarda. | Ver arriba | Aviso «Período creado.» Estado «Vigente». | |
| 13.21 | **[Ventas 1]** Pedido guiado para `PRUEBA-SIN CADENA 1`: agrega 1 `PRUEBA-TEMPORADA` y, en el resumen, mira el **IVU**. | — | **IVU 0.00** para esa línea (exenta por temporada). Agrega además 1 `PRUEBA-C`: el IVU solo sale de `PRUEBA-C` (3.00 × 11.5 % = 0.345, que se redondea a **0.35**: la regla del cálculo de impuestos es «mitad hacia afuera» a 2 decimales por línea (0.345 → 0.35); con la compañía en redondeo «por documento» también da 0.35, porque se redondea una sola vez la suma, 0.345). Sal del pedido sin enviarlo. | |
| 13.22 | **[Administrador]** Abre el período y cambia **«Vale desde»**. | — | El período ya empezó: la pantalla lo bloquea («El período ya empezó: solo se le puede cambiar la fecha final o darlo de baja.», **HTTP 409** si se pidiera por API). Pulsa **«Dar de baja»**: «Período dado de baja.» (limpieza: ya no exime nada). | |
| 13.23 | **[Administrador]** **Sistema → Ajustes de la compañía → Operación → «Avisos de vencimiento»**. | — | «Cuándo avisar» con los umbrales por omisión: «30 días antes», «15 días antes» y «5 días antes»; «Avisar a diario después de vencido» y **«Avisar al cliente»**. **Deja «Avisar al cliente» APAGADO** (no se mandan avisos a clientes). | |
| 13.24 | **[Administrador]** Negativos de umbrales: agrega `500`; agrega `30` otra vez; luego quita y vuelve a poner un umbral válido. | `500`; `30` | «Cada umbral es un número entero de días entre -365 y 365 (positivo = antes de vencer, 0 = el día, negativo = después).» **(HTTP 400)**; «Hay un umbral repetido.» **(HTTP 400)**. Deja los umbrales como estaban (30, 15 y 5). | |
| 13.25 | **[Administrador]** **Sistema → Reglas de aviso → «Nueva regla»**: evento **«Documento del cliente por vencer»**, destinatario tipo «Del evento» = **«Vendedores del cliente (ruta y preferido)»**, y **solo el canal «Campanita»** (apaga «Correo», SMS y Push). Regla activa. Guarda. (Si hiciste 12.16, crea igual una del evento **«Precio especial por vencer»**.) | — | Regla creada y activa. **No marques el canal «Correo»**. | |
| 13.26 | **[Administrador]** **Sistema → Trabajos programados**: busca **«Avisos de documentos por vencer»** y pulsa **«Ejecutar ahora»**. | — | Aviso ««Avisos de documentos por vencer» se ejecutará en unos segundos.» Después, «Último resultado»: «N aviso(s) nuevo(s): N por vencer y N vencido(s); N ya se habían avisado.» (cuenta también los de otros clientes de la compañía de prueba) o «Nada que avisar.» | |
| 13.27 | **[Administrador]** Corre el trabajo **otra vez**. | — | «Nada que avisar.» o la cuenta pasa a «ya se habían avisado»: **no repite** el mismo aviso. | |
| 13.28 | **[Administrador]** Abre Reglas de aviso → «Registro». | — | Aparece el aviso del documento de `PRUEBA-FARM 1` por «Campanita». Si el cliente no tuviera ruta ni vendedor preferido: «Omitido» con «El cliente no tiene ruta de venta ni vendedor preferido con usuario activo.» (`PRUEBA-FARM 1` sí los tiene, libreto 9). | |
| 13.29 | **[Administrador]** **Listas → Documentos por vencer**. | — | Título «Documentos por vencer»; buscador «Buscar cliente, tipo o número…»; filtro **«Vence dentro de»** (por omisión «30 días (el primer aviso)»; sus opciones son, en este orden: «30 días (el primer aviso)», «15 días», «30 días», «60 días», «90 días», «180 días» y «365 días»); interruptores **«Incluir vencidos»** e **«Incluir los que faltan el «hasta»»** (los dos vienen **encendidos**). Sale el certificado estatal de `PRUEBA-FARM 1` («en 25 días», «Por vencer»); el nombre del cliente lleva a su ficha. | |
| 13.30 | **[Administrador]** Cambia **«Vence dentro de»** a **«15 días»** (la opción más baja que ofrece el desplegable). | 15 días | El certificado (vence en 25 días) **sale** de la lista. Vuelve a «30 días (el primer aviso)». | |
| 13.31 | **[Administrador]** Renovación: en la ficha de `PRUEBA-FARM 1` sube **otro** certificado estatal, número `PRUEBA-E-002`, «Hasta» = hoy + 400 días, y a la pregunta «¿Aplicar la exención de IVU?» pulsa **«Cancelar»** (ese es el «no»: cierra la ventana y no aplica nada; el documento ya quedó subido). | `cert-estatal-PRUEBA.pdf`, hasta hoy+400 | El documento anterior pasa a **«Renovado»** y **desaparece** de «Documentos por vencer» (hay otro del mismo tipo con «hasta» posterior). | |
| 13.32 | **[Administrador]** Ficha de `PRUEBA-FARM 1` → **«Avisos al cliente»** → **«Documentos por vencer»**. | — | Nota «Solo sale por correo y solo si la compañía lo tiene encendido (Ajustes → Operación → Avisos de vencimiento). Apáguelo aquí si este cliente no debe recibirlo.» Los canales de **bandeja y SMS están apagados y no se pueden encender** (por API, pedir la bandeja da «El aviso de documentos por vencer solo sale por correo.» **HTTP 400**). | |
| 13.33 | **[Editor de clientes]** Ficha de `PRUEBA-FARM 1`. | — | Ve «Documentos del cliente» y puede subir/editar (tiene `clients.update`), pero **no** ve «Nueva exención» ni «Renovar» de impuestos (necesitan `tax.manage`). | |
| 13.34 | **[Consulta]** Ficha de `PRUEBA-FARM 1`. | — | Ve los documentos pero **no** «Subir documento», «Editar» ni «Quitar». | |
| 13.35 | **[Administrador]** Limpieza: apaga la regla de aviso que creaste en 13.25. | — | Regla apagada. | |
| 13.36 | **[Todos los pasos nuevos]** Idioma, tema y ancho: «Documentos del cliente», captura de exención, Impuestos (pestañas Exenciones y Exención por temporada), «Documentos por vencer» y «Avisos de vencimiento». | — | Todo traducido (los estados «Vigente», «Por vencer», «Renovado» y los mensajes); legible en oscuro; sin scroll horizontal a 360 px. | |

---

## Libreto 14 — Lote 249: modificaciones de órdenes de venta

**Objetivo:** cambiar una orden ya solicitada con la autorización del cliente, según la etapa de la mercancía; reversa mínima; reabrir el empaque; orden interna de adición; segunda aprobación; IVU manual por línea; precio editable al crear; historial con quién autorizó y evidencia; facturación al solicitar; y el bloqueo de eliminar una recolección ya facturada.
**Pantalla:** **Contabilidad → Ventas** → abrir una orden → **«Modificar orden»**, panel **«Modificaciones»**, botón **«Orden interna de adición»**, pestaña **«Por aprobar»**; **Almacén → Recolección y empaque**.
**Quién:** [Oficina] (registra: `sales.modify`), [Supervisor de ventas] (aprueba e IVU manual: `sales.modify.approve`, `sales.tax`), [Administrador] (reabre empaques: `warehouse.reopen-pack`), [Almacén] (despacha), [Ventas 1] y [Ventas 2] (precio). **Esto toca inventario y dinero.**
**Reglas por etapa:**

| Etapa de la mercancía | Qué se puede |
|---|---|
| Pedida y reservada, sin recolectar | Todo |
| Recolectada (se eligió «Decidirlo después» al despachar) | Todo; bajar por debajo de lo recolectado **deshace solo las recolecciones necesarias** (reversa mínima) |
| Empacada (con envío) | Todo, **reabriendo el empaque** (permiso `warehouse.reopen-pack`) |
| Ya salió (retiro, despacho manual…) | Lo que salió no se toca; se le puede **añadir** |
| Facturada | **Solo se le añade** (orden interna de adición) |

**Datos:** cliente `PRUEBA-SIN CADENA 1` (precios: lo que muestre la pantalla; las cifras se dan **como diferencias** para que no dependan de la lista), y `PRUEBA-FARM 1` para el IVU manual (con la exención estatal del libreto 13 vigente). Evidencia: `autorizacion-cliente-PRUEBA.png`. Quien autoriza en el cliente: «PRUEBA Cliente».

### 14A. Orden sin recolectar (M1): vista previa, guardar, historial y negativos

**Preparación:** **[Ventas 1]** crea y solicita **M1** con `PRUEBA-SIN CADENA 1`: `PRUEBA-C` × 10 y `PRUEBA-B` × 2, «Recogido» (asistente, 4.2 a 4.19 en corto). Anota el número.

| # | Quién y qué hace | Con qué datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 14.1 | **[Oficina]** Abre M1 (Contabilidad → Ventas). Mira los botones. | — | Estatus «Solicitada». Hay **«Modificar orden»**. En el panel **«Modificaciones»**: «Esta orden no tiene modificaciones.» | |
| 14.2 | **[Oficina]** Pulsa **«Modificar orden»**. | — | Ventana «Modificar la orden OV-…» con cuatro pasos: **Líneas**, **Términos**, **Autorización** y **Vista previa**. En «Líneas» cada línea muestra *Pedido · Recolectado · Empacado · Salió · Facturado*, la cantidad con su «Mínimo: N», el precio con «Precio de lista: …», «IVU manual» (si tienes `sales.tax`) y «Quitar línea». Las recolecciones (ninguna aún) en «Recolecciones de la orden». | |
| 14.3 | **[Oficina]** Cambia: `PRUEBA-C` de 10 a **12**; `PRUEBA-B` de 2 a **1**; y **«Agregar un producto»**: `PRUEBA-A` × 1. Pulsa «Siguiente» hasta «Autorización». | — | Las líneas muestran lo nuevo; el producto agregado aparece en «Productos que se agregan» («El producto entra con el precio de hoy del cliente; solo quien tiene sales.price puede escribir otro.»). | |
| 14.4 | **[Oficina]** Negativo (a): pulsa «Siguiente» sin llenar nada de «Autorización». | — | Pide: «Indique quién autorizó el cambio en el cliente.», «Indique cómo autorizó el cliente.», «Indique la fecha y la hora de la autorización.» e «Indique el motivo de la modificación.» (la pantalla). Por API: «Indique quién autorizó el cambio en el cliente.» y «Indique cómo autorizó el cliente (por teléfono, por correo, en persona o por mensaje).» **(HTTP 400)**, «Indique el motivo de la modificación.» **(HTTP 400)**. | |
| 14.5 | **[Oficina]** Negativo (b): pon la fecha de autorización de **mañana**. | Mañana | «La fecha de la autorización no puede ser futura.» **(HTTP 400)** (la ventana no deja avanzar o el servidor lo rechaza). Vuelve a «ahora». | |
| 14.6 | **[Oficina]** Llena la autorización: «Nombre de quien autorizó» `PRUEBA Cliente`, «Cargo» `Compras`, «Cómo autorizó» **«Por teléfono»**, «Fecha y hora» ahora, «Motivo del cambio» `Prueba de modificación`. Pulsa **«Siguiente»**. | — | Paso **«Vista previa»**: «Total antes» → «Total después», «Lo que cambia» línea por línea (Cambia, Agregada…), «Qué pasa en el almacén» (nada que deshacer) y el crédito. **No se ha escrito nada**: abre M1 en otra pestaña y sigue igual. | |
| 14.7 | **[Oficina]** Verifica la diferencia. | — | «Total después» − «Total antes» = (+2 × precio de `PRUEBA-C`) − (1 × precio de `PRUEBA-B`) + (1 × precio de `PRUEBA-A`), más el IVU de esas líneas. | |
| 14.8 | **[Oficina]** Pulsa **«Guardar la modificación»**. | — | Aviso «Modificación n.º 1 aplicada.» La orden queda con `PRUEBA-C` 12, `PRUEBA-B` 1 y la línea nueva de `PRUEBA-A`, **todo reservado**. En Productos e inventario el reservado de cada producto cambió en la misma medida. | |
| 14.9 | **[Oficina]** En el panel **«Modificaciones»** de la orden mira el historial. | — | Una fila: «N.º» 1, «Tipo» «Modificación», «Registrada» (fecha), «Registró» (tú), **«Autorizó (cliente)»** `PRUEBA Cliente`, «Cambio del total». «Ver detalle» abre «Modificación n.º 1 de OV-…» con el antes y el después y el cómo autorizó (**Por teléfono**). | |
| 14.10 | **[Oficina]** Negativos: «Modificar orden» sin ningún cambio (solo autorización) y pasa a la vista previa. | — | No deja guardar: «Indique al menos un cambio.» **(HTTP 400)**. | |
| 14.11 | **[Oficina]** Negativo: «Quitar línea» a **todas** las líneas. | — | En la «Vista previa» sale el recuadro rojo **«No se puede registrar así:»** con «No se pueden quitar todas las líneas: para eso cancele la orden.» y «Guardar la modificación» queda apagado (la vista previa responde HTTP 200 con el texto; el **HTTP 422** solo lo da el guardado por API). Prueba «Quitar línea» solo a una: la línea sale **«Quitada»** y se puede «Deshacer quitar». Cancela la ventana sin guardar. | |
| 14.12 | **[Ventas 1]** (sin `sales.modify`) abre M1. | — | **No** ve «Modificar orden». (El rol «Ventas» ya no puede cambiar órdenes solicitadas.) | |
| 14.13 | **[Ventas 2]** Pedido guiado, paso Productos, de un cliente: mira si puede escribir el precio de un producto con precio de lista. | `PRUEBA-A` | **No** hay campo para escribir el precio (falta `sales.price`). | |
| 14.14 | **[Ventas 1]** (con `sales.price`) Mismo lugar. | Precio `PRUEBA-A` = 4.00 | Hay un campo **«Precio de PRUEBA-A»** («Otro precio»). Al escribir 4.00 la línea muestra el chip **«Precio manual»** y «Precio escrito a mano; el de lista es {precio}.» | |
| 14.15 | **[Oficina]** (sin `sales.price`) en «Modificar orden» de M1 intenta **cambiar el precio** de `PRUEBA-C` a un valor distinto del de lista. | — | El campo no se puede cambiar o al guardar: «Cambiar el precio exige el permiso de precios (sales.price).» **(HTTP 403)**. | |
| 14.16 | **[Oficina]** Evidencia obligatoria: **[Administrador]** en la ficha de `PRUEBA-SIN CADENA 1` → Perfil → **«Modificaciones de órdenes»** pon la evidencia en **«Obligatoria»** y guarda («Ajustes del cliente guardados.»). **[Oficina]** intenta otra modificación de M1 (sube `PRUEBA-C` en 1) **sin adjuntar**. | — | La ventana dice «Evidencia (obligatoria)» y no deja avanzar: «Adjunte la evidencia de la autorización: es obligatoria.» (la pantalla; por API «Adjunte la evidencia de la autorización del cliente (captura del correo o del mensaje): es obligatoria para este cliente.» **HTTP 400**). | |
| 14.17 | **[Oficina]** Adjunta `autorizacion-cliente-PRUEBA.png` y guarda. | `autorizacion-cliente-PRUEBA.png` | «Modificación n.º 2 aplicada.» En «Ver detalle» de la n.º 2 se ve la **evidencia adjunta**. (Por API, usar el mismo archivo en otra modificación da «Ese archivo ya respalda otra modificación: adjunte otro.» **HTTP 409**.) | |
| 14.18 | **[Administrador]** Devuelve la evidencia del cliente a **«Como la compañía»**. | — | Guardado. | |

### 14B. Orden recolectada (M2): reversa mínima

**Preparación:** **[Ventas 1]** crea y solicita **M2** (`PRUEBA-SIN CADENA 1`, `PRUEBA-C` × 6, **«Entrega»** con consignatario del directorio). **Debe ser «Entrega», no «Recogido»:** con «Recogido» las recolecciones **no se pueden deshacer** (la orden las marca «Es un recogido: lo recolectado ya se lo llevó el cliente.» y el mínimo de la línea es 4); la reversa de 14.19 a 14.24 solo existe en órdenes con «Entrega». **[Almacén]** despacha **2** unidades de `PRUEBA-C` y en «¿Qué sigue con lo despachado?» elige **«Decidirlo después»** (recolección **E2a**); despacha **otras 2** y vuelve a elegir «Decidirlo después» (**E2b**). Quedan 2 reservadas.

| # | Quién y qué hace | Con qué datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 14.19 | **[Oficina]** Abre M2 → «Modificar orden». | — | Arriba, en las recolecciones: **«Recolectada: se puede deshacer»** para E2a y E2b. La línea `PRUEBA-C`: Pedido 6, Recolectado 4 y su «Mínimo: …» (anótalo: una recolección se puede deshacer, así que el mínimo no es 4). | |
| 14.20 | **[Oficina]** Baja `PRUEBA-C` a **3**, llena la autorización y pasa a «Vista previa». | Cantidad 3 | **«Qué pasa en el almacén»**: «Se deshace la recolección EMP-…» **solo de la más reciente (E2b)**. E2a **no** aparece. | |
| 14.21 | **[Oficina]** Guarda. | — | «Modificación n.º 1 aplicada.» | |
| 14.22 | **[Almacén]** Abre M2 y su tabla «Despachos de la orden». | — | E2a: «Despachado» (sigue recolectada, 2 unidades). E2b: **«Deshecho»**. **Cantidades coherentes:** Pedido **3** = Recolectado **2** + Reservado **1** (0 backorder). La línea volvió a **«reservada»** por la parte que quedó sin recolectar; no hay cantidades negativas ni sobrantes. | |
| 14.23 | **[Administrador]** **Kárdex de movimientos**: busca `PRUEBA-C`. | — | Aparecen los movimientos de E2a y E2b, y para E2b un movimiento de **reversa** que devuelve las 2 unidades a su posición: en «Tipo» el chip dice **«Ajuste»** (es una entrada de ajuste del sistema), con cantidad positiva (+2), y su motivo dice **«Reversa de recolección»** (columna «Motivo»). Productos e inventario: la existencia de `PRUEBA-C` subió 2 y el reservado de la orden es 1. | |
| 14.24 | **[Oficina]** Límite de la reversa: en M2 abre «Modificar orden» y baja `PRUEBA-C` a **1** (menos de lo que queda recolectado). **No guardes.** | 1 | La vista previa muestra que ahora se deshace **también** la recolección E2a («Se deshace la recolección EMP-…»): es lo mínimo necesario para que Recolectado + Reservado sumen el nuevo pedido. Sin errores ni cantidades negativas. Cierra la ventana. (Una recolección se deshace **entera**: no hay reversa parcial.) | |

### 14C. Orden empacada (M3): reabrir el empaque (solo si la compañía tiene **entrega** configurada)

**Preparación:** si **no** hay entrega configurada (tipo de servicio, consignatario del directorio y tarifa), **omite 14C y 14E-adición-unida y anota "no probado: sin entrega"**. (El script de datos del anexo H deja una tarifa fija STANDARD/BOX en los clientes `PRUEBA-*`, así que en Advance Solutions **sí se puede probar**; ya se probó el 2026-12-02 y los resultados reales están en los pasos 14.25 a 14.33.) Si la hay: **[Ventas 1]** crea y solicita **M3** (`PRUEBA-SIN CADENA 1`, `PRUEBA-C` × 4, **«Entrega»** con consignatario). **[Almacén]** despacha todo con **«Decidirlo después»** (E3). **[Administrador]** en la ficha de la orden pulsa «Crear entrega» (o «Empacar» en Recolección y empaque): tipo de servicio, consignatario del directorio, 1 paquete (piezas 4, peso 2 kg) y **«Empacar y crear envío»**: «Empacada: se creó el envío …».

| # | Quién y qué hace | Con qué datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 14.25 | **[Oficina]** M3 → «Modificar orden»: baja `PRUEBA-C` a 3. | — | Arriba: **«Empacada: se puede reabrir»**. Como la **Oficina no tiene** `warehouse.reopen-pack`: aviso «EMP-… ya está empacada y reabrir el empaque exige el permiso warehouse.reopen-pack. Lo que quiera añadir puede ir en una orden interna de adición.» y no se puede marcar la casilla. Por API, guardar sin reabrir da **HTTP 422** (con el texto de 14.26) y guardar marcando reabrir da **HTTP 403** «Reabrir el empaque exige el permiso warehouse.reopen-pack.» (el aviso largo de la ventana es texto de pantalla). El mínimo de la línea es 4 (0 reabriendo). | |
| 14.26 | **[Administrador]** M3 → «Modificar orden»: baja `PRUEBA-C` a 3 **sin** marcar la casilla de reabrir y pasa a «Vista previa». | — | En la «Vista previa»: recuadro rojo **«No se puede registrar así:»** con «PRUEBA-C está en el empaque EMP-…: para cambiarla marque «Reabrir el empaque» (permiso warehouse.reopen-pack).» y «Guardar la modificación» apagado (la vista previa responde HTTP 200; el **HTTP 422** es del guardado por API). | |
| 14.27 | **[Administrador]** Marca **«Reabrir el empaque …»** (con el número del empaque y el de su envío) y guarda (con autorización completa). | — | «Modificación n.º 1 aplicada.» La modificación **no pide motivo** para reabrir (el motivo solo lo exigen «Reabrir el empaque» suelto y «Unir al envío»). La vista previa anuncia: «Se reabrió el empaque EMP-…; se deshizo la recolección EMP-… (el almacén vuelve a despachar).» La recolección **no** vuelve a «Recolectada»: como bajar a 3 es menos de lo recolectado (4), se **deshace entera** (queda «Eliminada»), el inventario regresa (+4) y la orden vuelve a **«Solicitada»** con 3 reservadas (el almacén tiene que volver a despachar). El **envío se da de baja**. | |
| 14.28 | **[Administrador]** Almacén → Recolección y empaque → una recolección **suelta** empacada (otra orden) → **«Reabrir el empaque»**, sin motivo. | — | «Indique el motivo para reabrir el empaque.» (la pantalla; **HTTP 400** del servidor). Con motivo: «Empaque … reabierto.»; la recolección queda «Recolectada», sin número de envío, se puede volver a empacar, y su envío se da de baja. | |
| 14.29 | **[Equipo técnico]** Con un usuario sin `warehouse.reopen-pack`, `POST /api/v1/pick-batches/{id}/reopen-pack`; y sobre una recolección que no está empacada. | — | «Reabrir el empaque exige el permiso warehouse.reopen-pack.» **(HTTP 403)**; «La recolección … no está empacada.» **(HTTP 422)** (probado: 403 sin mensaje en el cuerpo y 422 «La recolección EMP-… no está empacada.»). | |

### 14D. Orden que ya salió y orden facturada: solo adición

**Preparación:** **M4**: **[Ventas 1]** crea y solicita (`PRUEBA-SIN CADENA 1`, `PRUEBA-C` × 4, «Recogido»); **[Almacén]** despacha todo con **«Retiro»** (todo sale). La orden **V1** (libreto 4 a 6) ya está **facturada** (F1).

| # | Quién y qué hace | Con qué datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 14.30 | **[Oficina]** Abre M4 → «Modificar orden» e intenta bajar `PRUEBA-C` a 3. | — | **Ni siquiera se llega a editar líneas**: «Modificar orden» abre una ventana de aviso con un recuadro de aviso que dice «La orden ya salió completa: solo se le puede añadir con una orden interna de adición.», la ayuda de la adición, la lista de facturas de la orden y el botón **«Orden interna de adición»** (más «Cerrar»). No es un error de servidor (sin código HTTP en pantalla); el **HTTP 422** con ese mismo texto solo lo da el guardado por API. | |
| 14.31 | **[Oficina]** En M4 pulsa **«Orden interna de adición»**: `PRUEBA-C` × 2, autorización completa (`PRUEBA Cliente`, «Por teléfono», motivo). **«Crear la adición»**. | — | Aviso «Adición OV-… creada y solicitada.» (anótala como **A4**). Es una **orden aparte** con la insignia **«Adición»** y la leyenda «Adición de OV-…»; copia del cliente el mismo **vendedor y ruta**; queda **solicitada y reservada**, **sin pedir firma**. En M4, el panel «Modificaciones» muestra una fila de tipo **«Adición»** y «Adiciones de esta orden». | |
| 14.32 | **[Oficina]** Negativo: intenta **cancelar M4** (ya despachada completa, con la adición A4 abierta). Repite con el **[Administrador]**. | — | **Oficina: HTTP 403** (no tiene permiso de cancelar). **Administrador: HTTP 422** «Solo se puede cancelar una orden en borrador o solicitada que no se haya despachado.» (M4 ya salió completa). El mensaje «La orden tiene adiciones abiertas (OV-…): cancélelas o despáchelas antes de cancelar esta.» **no se puede provocar con una orden que ya salió completa**: **no probado**. Variante para intentarlo: una orden «Solicitada» no despachada del todo a la que se le creó una adición abierta (como OV-00013 con OV-00021 de 14.33), cancelada por quien tenga el permiso; no se ejecutó, anótalo «no probado» si no la haces. | |
| 14.33 | **[Almacén]** Despacha la adición A4 («Decidirlo después» si hay entrega; si no, «Retiro»). Si hubo entrega, abre su recolección. | — | Con entrega: la recolección de A4 tiene el botón **«Unir al envío de OV-…»**. Si el destino ya está empacado, pide **«Reabrir el empaque de EMP-… (warehouse.reopen-pack)»** y un motivo: «{EMP} ya está empacada: marque «Reabrir el empaque» para unir esta recolección a su envío.»; con el permiso, «La recolección … se unió al envío.» y la maestra toma el **número EMP** del envío reabierto. **Sin entrega, «no probado»**. Resultados reales (probado el 2026-12-02): sin marcar reabrir, **HTTP 422** «EMP-… ya está empacada: marque «Reabrir el empaque» (permiso warehouse.reopen-pack) para unir esta recolección a su envío.»; marcando reabrir **sin el permiso (Almacén), HTTP 403** «Reabrir el empaque exige el permiso warehouse.reopen-pack.»; con el Administrador, sin motivo **HTTP 400** «Indique el motivo para reabrir el empaque.» y con motivo 200: las **dos recolecciones quedan en la maestra con el número EMP del empaque reabierto** (la de la orden madre y la de la adición), «Recolectada», y el **envío anterior se da de baja**. | |
| 14.34 | **[Oficina]** Abre **V1** (ya facturada, F1) → «Modificar orden» e intenta cambiar una cantidad. | — | Igual que en 14.30: «Modificar orden» abre la ventana de aviso con el recuadro «La orden ya está facturada: solo se le puede añadir. Quitar o bajar se hace con una nota de crédito.» (sin código HTTP en pantalla; **HTTP 422** solo por API al guardar), las facturas de la orden y el botón «Orden interna de adición». En la ficha de la orden, el panel **«Facturas y QuickBooks»** muestra F1. | |
| 14.35 | **[Oficina]** En V1 pulsa «Orden interna de adición»: `PRUEBA-C` × 1 con autorización completa. **[Almacén]** la despacha («Retiro»). **[Administrador]** genera y aprueba una **nueva corrida** de facturación para `PRUEBA-FARM 1` (6.3 a 6.8). | — | La adición se factura **aparte** (F4, otra factura). La descripción de su línea dice «OV-… (adición de OV-… · complementa FAC-…) · …». En Ventas → «QuickBooks», al exportar, el archivo `.iif` lleva en el `MEMO` del `TRNS` de esa factura el número de la adición con la referencia a su orden madre y a las facturas de ella, con este formato: «OV-00045 (adición de OV-00040 · FAC-00012)» (sin facturas anteriores de la madre: «OV-00045 (adición de OV-00040)»). | |

### 14E. Segunda aprobación (M5)

**Preparación:** **[Ventas 1]** crea y solicita **M5** (`PRUEBA-SIN CADENA 1`, `PRUEBA-C` × 5, «Recogido»).

| # | Quién y qué hace | Con qué datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 14.36 | **[Administrador]** **Sistema → Ajustes de la compañía → Operación → «Modificaciones de órdenes»**: «Segunda aprobación» = **«Siempre»**; guarda. | — | «Ajustes de modificaciones guardados.» Las opciones son «No pide», «Siempre» y «Sobre un monto» (esta pide «Monto del cambio del total» y, vacío: «Con «Sobre un monto» indique un monto mayor que 0.» **HTTP 400**). | |
| 14.37 | **[Oficina]** M5 → «Modificar orden»: sube `PRUEBA-C` a **6**, autorización completa, «Vista previa». | — | La vista previa dice **«Pide segunda aprobación»** («Toda modificación de este cliente pide la aprobación de otra persona.»). | |
| 14.38 | **[Oficina]** Pulsa **«Guardar la modificación»**. | — | Aviso «Modificación n.º 1 registrada: espera la segunda aprobación y no se aplicó nada todavía.» La orden **no cambia** (sigue 5) y muestra la etiqueta **«Modificación pendiente»** y el aviso «Modificación n.º 1 pendiente de segunda aprobación». | |
| 14.39 | **[Oficina]** Intenta registrar **otra** modificación en M5. | — | «La orden ya tiene la modificación n.º 1 pendiente de aprobación: resuélvala (apruebe, rechace o retire) antes de registrar otra.» (pantalla; por API: «La orden ya tiene una modificación por aprobar (n.º 1): apruébela, recházela o retírela antes de registrar otra.» **HTTP 409**). | |
| 14.40 | **[Almacén]** Mientras está pendiente, abre M5. | — | El almacén **no se bloquea**: puede despacharla (no lo hagas todavía). | |
| 14.41 | **[Oficina]** Abre la pestaña **«Por aprobar»** de Órdenes de venta. | — | **No** la ve (necesita `sales.modify.approve`). | |
| 14.42 | **[Administrador]** Caso «la misma persona»: en **M1** registra una modificación (sube `PRUEBA-C` en 1, autorización completa); queda pendiente. Luego, con el **mismo** usuario, abre «Por aprobar» → «Revisar» e intenta aprobarla. | — | El botón «Aprobar y aplicar» no está disponible o dice «La segunda aprobación la da otra persona, no quien registró la modificación.»; por API: «La segunda aprobación la da otra persona: quien registró la modificación no puede aprobarla.» **(HTTP 403)**. (Retira esa modificación con «Retirar» antes de seguir.) | |
| 14.43 | **[Supervisor de ventas]** Abre la pestaña **«Por aprobar»**. | — | Panel «Modificaciones por aprobar» con buscador «Buscar por orden o cliente», una fila de M5 con «Revisar» y la ayuda «Aprueba otra persona que quien registró la modificación (permiso sales.modify.approve).» | |
| 14.44 | **[Supervisor de ventas]** Pulsa **«Revisar»**. | — | Detalle de la modificación: antes y después, quién la registró, **quién autorizó en el cliente** y cómo, y la nota de «Decisión». | |
| 14.45 | **[Supervisor de ventas]** Pulsa **«Rechazar»** **sin nota**. | — | «Escriba una nota para rechazar la modificación.» (la pantalla; servidor: «Indique por qué se rechaza la modificación.» **HTTP 400**). | |
| 14.46 | **[Supervisor de ventas]** Pulsa **«Aprobar y aplicar»**. | — | «Modificación n.º 1 aprobada y aplicada.» M5 queda con `PRUEBA-C` 6 y su historial muestra la n.º 1 con quién registró y quién autorizó. | |
| 14.47 | **[Oficina]** Registra otra modificación de M5 (queda pendiente); **[Almacén]** **despacha** M5 antes de aprobarla; **[Supervisor de ventas]** intenta **«Aprobar y aplicar»**. | — | «La orden cambió desde que se registró la modificación (se despachó, se facturó, se empacó o se modificó): recházela y registre otra.» **(HTTP 409)**. Rechaza con nota. | |
| 14.48 | **[Oficina]** Registra otra pendiente en otra orden y pulsa **«Retirar»**. | — | «Modificación n.º … retirada: no se aplicó nada.» | |
| 14.49 | **[Administrador]** Devuelve «Segunda aprobación» a **«No pide»** y guarda. | — | Guardado (para no estorbar el resto de las pruebas). | |

### 14F. IVU manual por línea (M6)

**Preparación:** el cliente `PRUEBA-FARM 1` tiene la exención estatal vigente (libreto 13). **[Ventas 1]** crea y solicita **M6**: `PRUEBA-A` × 2 y `PRUEBA-C` × 2, «Recogido».

| # | Quién y qué hace | Con qué datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 14.50 | **[Administrador]** Abre M6. Mira el «Impuesto» de las líneas. | — | Cada línea paga solo el municipal (1 %): IVU = importe × 1 % (la exención estatal del cliente). Anota el IVU de `PRUEBA-A`. | |
| 14.51 | **[Oficina]** (sin `sales.tax`) M6 → «Modificar orden». | — | **No** ve «IVU manual». Por API, al guardar una modificación con IVU manual: «Falta el permiso 'sales.tax'.» **(HTTP 403)**. | |
| 14.52 | **[Supervisor de ventas]** M6 → «Modificar orden» → en `PRUEBA-A` pulsa **«IVU manual»**: «IVU manual (%)» `11.5` y «Motivo del IVU manual» `Prueba IVU manual`; autorización completa. | 11.5 % | La vista previa muestra «Razón del IVU» = manual y el IVU de `PRUEBA-A` = **cantidad × precio × 11.5 / 100** (redondeado al centavo). **Solo cambia esa línea.** | |
| 14.53 | **[Supervisor de ventas]** Negativos: IVU de `150`; y motivo vacío. | 150; vacío | «El IVU debe estar entre 0 y 100 %.» (pantalla; servidor: «El IVU de la línea debe estar entre 0 y 100 %.» **HTTP 400**); «Indique el motivo del IVU manual.» (**HTTP 400**). | |
| 14.54 | **[Supervisor de ventas]** Corrige y guarda (11.5 %). | — | «Modificación n.º 1 aplicada.» `PRUEBA-A` queda con IVU manual («IVU manual 11.5 %»); **`PRUEBA-C` conserva la exención del cliente** (sigue pagando solo 1 %). La exención del cliente **no se dañó**. | |
| 14.55 | **[Supervisor de ventas]** Nueva modificación: en `PRUEBA-A` **«Quitar IVU manual»**. | — | La línea vuelve a su cálculo normal **con la exención estatal del cliente** (1 %). | |

### 14G. Facturar al solicitar («Cuando el usuario decida») y bloqueo de eliminar una recolección facturada

| # | Quién y qué hace | Con qué datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 14.56 | **[Administrador]** **Contabilidad → Facturación → «Ajustes»** → «Cuándo se factura el producto vendido» → **«Cuando el usuario decida (orden aprobada)»**; guarda. | — | La opción tiene su ayuda («…se factura cuando alguien lo pide, una vez aprobada la orden…»). Guardado. **Recuerda devolverlo a «Al despachar (recoger)» en 14.60.** | |
| 14.57 | **[Ventas 1]** Crea y solicita **M7** con el cliente **`PRUEBA-FARMACIA 4`** (así la corrida toma solo esta orden): `PRUEBA-C` × 3, «Recogido»; **no la despaches**. | — | Pantalla «Pedido enviado». | |
| 14.58 | **[Administrador]** **Facturación → «Nueva corrida»** (cliente `PRUEBA-FARMACIA 4`) → «Generar» → «Marcar como revisada» → «Aprobar y emitir». | — | La corrida toma **M7 aunque no se haya despachado** (se factura lo pedido). Factura emitida (anota FAC como la de M7). | |
| 14.59 | **[Oficina]** Abre M7. | — | En la ficha aparece **«Facturas y QuickBooks»** con la factura y, en «Modificar orden», el aviso de que **solo se le puede añadir**. | |
| 14.60 | **[Administrador]** Devuelve «Cuándo se factura el producto vendido» a **«Al despachar (recoger)»**. | — | Guardado. | |
| 14.61 | **[Almacén]** **Almacén → Recolección y empaque** → pestaña «Por documento» → la fila de V1 → en la ficha del documento toca la recolección **E1** (EMP-…, ya facturada con F1) para abrir **la ficha de la recolección**; ahí, en el pie, está el botón **«Eliminar»** (la ficha del documento **no** lo trae). Otra vía: pestaña «Por movimiento», fila de E1, ícono de papelera «Eliminar». Solo se ofrece mientras la recolección esté «Recolectada» (o «Empacada» de una orden inicial) y con `warehouse.pick`. | — | Diálogo «¿Eliminar la recolección EMP-…? El inventario vuelve a su posición original.» Al confirmar: «La recolección EMP-… ya está facturada (FAC-…): no se puede deshacer.» **(HTTP 409)**. Nada cambia: V1 sigue «Despachada». (Con la base «Al entregar» pasa igual; con «Cuando el usuario decida» sí se permitiría, lo facturado queda como estaba: **no se prueba aquí**.) | |
| 16.8 | Comodín desconocido en el patrón (`PO-{zz}-#####`) | «El comodín {zz} no existe. Use {yyyy}, {yy}, {MM}, {dd}, {HH}, {mm}, {ss}, {client} o {consignee}.» | 400 |
| 16.9 | Reinicio anual sin año | «Para reiniciar cada año el patrón debe llevar {yyyy} o {yy}.» | 400 |
| 16.10 | `{client}` en la orden de compra | «El documento «Orden de compra» no tiene cliente; no puede llevar {client}.» | 400 |
| 16.11 | Patrón que resuelve a más de 40 | «Con ese patrón el número queda de 41 caracteres (resuelto: …); el máximo es 40.» | 400 |
| 16.12 | Patrón sin `#` / con carácter no permitido | «El patrón debe incluir al menos un '#' para el consecutivo.» · «Carácter no permitido en el patrón: ' '. Use letras, dígitos y - _ / . # @.» | 400 |
| 16.21 (API) | Bajar el siguiente número | «El siguiente número no puede ser menor que el último emitido (PO-AAAA-00099).» | 409 |
| 16.21 (API) | Siguiente número 0 | «El siguiente número debe ser 1 o más.» | 400 |
| 16.21 (API) | Guardar, subir o restablecer sin confirmar la identidad | «Esta acción requiere reautenticación reciente (AAL2).» | 403 |
| 14.62 | **[Equipo técnico]** Negativos por API: modificación de otra compañía; `PATCH` de una línea sin autorización; con un usuario solo `sales.create`. | — | Orden de otra compañía: «Orden de venta no encontrada.» **(HTTP 404)**; `PATCH …/lines/{id}` sin autorización: «Indique quién autorizó el cambio en el cliente.» **(HTTP 400)**; con un usuario que solo tiene `sales.create`: **HTTP 403 sin mensaje** (el permiso `sales.modify` lo exige el propio endpoint). | |
| 14.63 | **[Todos los pasos nuevos]** Idioma, tema y ancho: «Modificar orden» (cuatro pasos), historial, «Por aprobar», «Orden interna de adición», «Reabrir el empaque» y «Unir al envío». | — | Todo traducido; las tablas de líneas y la vista previa legibles en oscuro; a 360 px sin scroll horizontal de página. | |

---

# PARTE 3 — Integración

## Libreto 15 — Todo encadenado: de la compra a la venta, la factura, QuickBooks y el análisis

**Objetivo:** recorrer **de punta a punta** lo viejo y lo nuevo con datos propios y limpios: producto nuevo → compra importada y exportada a QuickBooks → recibo → cliente en una cadena y una ruta, con precio especial y exención de IVU respaldada por su documento → venta con el asistente → modificación con autorización → recolección y despacho → factura → exportar a QuickBooks → análisis de ventas.
**Quién:** [Administrador], [Ventas 1], [Oficina], [Almacén]. [Consulta] para un caso de permisos.
**Datos propios de este libreto** (para no depender de los demás): producto `PRUEBA-INT-1` (costo 2.00, precio de venta 6.00); proveedor `PRUEBA-PROVEEDOR 1`; cliente **`PRUEBA-INT 1`** (ya viene creado por el script de preparación: crédito 30 días, sin cadena, sin ruta, sin exención); cadena `PRUEBA-CADENA INT`; ruta `PRUEBA-RUTA INT`; archivo `docs/pruebas/datos-libreto/compras-integracion-PRUEBA.csv` (punto y coma, sin encabezado, **una** fila: `PRUEBA-INT-OC-1;PRUEBA-INT-1;100;2.00;2026-11-30`, o sea **un** documento con `PRUEBA-INT-1` × 100 a 2.00; total 200.00; validado contra el importador con la misma plantilla); la plantilla `PRUEBA-Plantilla compras` del libreto 11 (si no la hiciste, créala como en 11.9).
**Cifras que se esperan** (tasas 10.5 % estatal y 1 % municipal): venta de 10 unidades a **5.00** (precio especial) = 50.00; con la exención estatal paga solo el municipal: **IVU 0.50**; total **50.50**. Tras modificar a 12 unidades: 60.00 + 0.60 = **60.60**.
**Por qué la compra se importa con plantilla y no con el formato QuickBooks:** una orden que «Vino de QuickBooks» **no se puede exportar** de vuelta. Para probar la ida a QuickBooks hace falta una orden de origen «Excel / archivo».

| # | Quién y qué hace | Con qué datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 15.1 | **[Administrador]** **Producto nuevo desde cero:** Productos e inventario → «Nuevo producto»: SKU `PRUEBA-INT-1`, nombre `PRUEBA INTEGRACION 1`, marca `PRUEBA`, punto de reorden 5, «Costo de compra» 2.00, «Precio de venta» 6.00. «Guardar». Luego ábrelo y «Poner foto» (`foto-PRUEBA.png`). | — | «Producto creado.» y «Foto guardada.» En la lista: Disponible 0, Total 0, estatus «Bajo mínimo». | |
| 15.2 | **[Administrador]** **Compra importada:** Contabilidad → Compras → «Importar» → Origen **«Plantilla (la del usuario)»** → plantilla `PRUEBA-Plantilla compras` → estatus «Completada (enviada, lista para recibir)» → el almacén de Advance Solutions → archivo → **«Revisar»**. | `compras-integracion-PRUEBA.csv` | «1 órdenes en el archivo: 1 listas, 0 bloqueadas, 0 ya importadas, 0 omitidas.» Fila «Lista» (`PRUEBA-INT-OC-1`, `PRUEBA-PROVEEDOR 1`, 1 línea). | |
| 15.3 | **[Administrador]** Pulsa **«Importar 1»**. | — | «1 órdenes de compra importadas.» Anota el PO-… como **PI**. En la lista: chip «Enviada», Origen **«Excel / archivo»**, QuickBooks **«Por pasar»**. En su ficha: `PRUEBA-INT-1` cantidad 100, costo unitario 2.00; sin faltantes. | |
| 15.4 | **[Administrador]** **Exportar la compra a QuickBooks:** Compras → botón **«QuickBooks»** → PI → «ver datos». | — | PI aparece en «Pasar órdenes de compra a QuickBooks». «ver datos» muestra `PRUEBA-INT-1` como producto nuevo (Ítem en QuickBooks, Costo 2.00). | |
| 15.5 | **[Administrador]** Pulsa **«Exportar 1»**. | — | Se baja `teikem-quickbooks-compras-….iif`. Pregunta «¿Ya las importaste en QuickBooks? (1)». | |
| 15.6 | **[Equipo técnico / Oficina]** Abre el `.iif`. | — | Estructura de 11.19: `!INVITEM` + un `INVITEM` de `PRUEBA-INT-1` (precio `6.00`, costo `2.00`); `!VEND` + un `VEND` de `PRUEBA-PROVEEDOR 1` solo si el proveedor sale como nuevo (si lo importaste en el libreto 2, no sale); los encabezados `!TRNS`, `!SPL`, `!ENDTRNS`; un `TRNS` tipo `PURCHORD`, cuenta «Purchase Orders», proveedor `PRUEBA-PROVEEDOR 1`, monto **-200.00**, `DOCNUM` = PI, `MEMO` «Importada con la plantilla «PRUEBA-Plantilla compras» PRUEBA-INT-OC-1.», `DUEDATE` vacío; un `SPL` de **200.00**, cuenta `Inventory Asset`, memo `PRUEBA INTEGRACION 1`, cantidad `100`, precio `2.00` e `INVITEM` `PRUEBA-INT-1`; `ENDTRNS`. | |
| 15.7 | **[Oficina — paso manual externo, en QuickBooks Desktop de PRUEBA]** Archivo › Utilidades › Importar › Archivos IIF…; escoge el archivo. | — | Anota el resultado exacto (aceptó o error). **Pendiente de validar con el archivo de empresa de Solutions (anexo F).** Si no hay QuickBooks de prueba: «no se hizo». | |
| 15.8 | **[Administrador]** Contesta en Teikem: si QuickBooks lo aceptó, **«Sí, ya están (1)»**; si no se importó, **«Todavía no»**. | — | PI queda **«En QuickBooks»** o **«Exportada, por confirmar»**, según lo que contestaste. | |
| 15.9 | **[Administrador]** **Recibo:** Almacén → Recibo → «Nuevo recibo» → «Contra orden de compra» → el almacén de Advance Solutions → PI → «Crear recibo» → **«Usar posiciones sugeridas»** → **«Confirmar recibo»** (y confirma). En «Modo de recepción» elige **«Directo a posición»** (el almacén de Advance Solutions está en «Con acomodo» pero su zona de recepción no tiene posiciones). | Modo «Directo a posición»; posición `PISO` | «Recibo REC-… creado.» (anótalo); «Usar posiciones sugeridas» no propone nada para un producto nuevo sin existencia («0 asignadas, 1 sin sugerencia»): escoge la posición **PISO** a mano en la línea; «Recibo REC-… confirmado.» Chip «Acomodado». | |
| 15.10 | **[Administrador]** Mira Compras y Productos e inventario. | — | PI con el chip **«Recibida»**; **recibir no cambió su estado de QuickBooks** (sigue como lo dejaste en 15.8). `PRUEBA-INT-1`: Disponible 100, Total 100. «Unidades totales» subió 100. | |
| 15.11 | **[Supervisor de ventas]** **Cadena:** Listas → Cadenas → «+ Nueva cadena» `PRUEBA-CADENA INT`; en «Agregar clientes» elige `PRUEBA-INT 1` → «Agregar 1». | — | «Cadena creada.» y «1 clientes agregados (0 ya estaban).» | |
| 15.12 | **[Supervisor de ventas]** **Ruta:** Análisis de ventas → Configuración → «Rutas» → «Nueva ruta» `PRUEBA-RUTA INT` → «Personas» → «Agregar persona» **Ventas 1**, «Titular». Luego en la ficha de `PRUEBA-INT 1` (panel de venta): ruta `PRUEBA-RUTA INT`, vendedor preferido **Ventas 1**; guarda. | — | «Se agregó a … a la ruta.» y «Se guardó la venta del cliente.» «Ruta propia»; equipo de la ruta: Titular Ventas 1; «Vendedor propuesto» Ventas 1. **La cadena no cambió la ruta** (son cosas distintas). | |
| 15.13 | **[Supervisor de ventas]** **Precio especial:** ficha del cliente → «Precios especiales» → `PRUEBA-INT-1`, precio **5**, «Desde» hoy, «Hasta» hoy + 30 días → «Agregar precio especial». | 5.00 | «Precio especial agregado.» «Vigente»; «Se cobra hoy» **«Precio especial»** 5.00 (el precio de venta del producto, 6.00, no compite); el «Hasta» no sale en ámbar (faltan más de 14 días). | |
| 15.14 | **[Administrador]** **Exención con documento:** ficha del cliente → «Documentos del cliente» → sube `cert-estatal-PRUEBA.pdf` (tipo «Certificado de exención de IVU estatal», número `PRUEBA-INT-E1`, «Hasta» hoy + **20** días) → «Sí, aplicar» → «Solo estos componentes» → **estatal** → «Aplicar exención». | — | «Documento subido.», «Por vencer» (en 20 días) y «Exención aplicada.» El documento dice «Respalda exención». Simulador de Impuestos con el cliente y 100: **1.00**. | |
| 15.15 | **[Ventas 1]** **Venta con el asistente:** Contabilidad → Ventas → «Con asistente» → cliente `PRUEBA-INT 1`. | — | En el paso 1 sale **«Exención de IVU:» «El certificado de exención de IVU de este cliente vence el {fecha} (en 20 días): después se cobrará el IVU.»** (solo avisa). Forma de pago Crédito, 30 días. | |
| 15.16 | **[Ventas 1]** «Siguiente»; en el paso 2 escribe la cantidad. | `PRUEBA-INT-1`: 10 | Precio **5.00** con el chip **«Precio especial»**. Carrito: «Carrito: 1 producto(s), 10 unidad(es)». | |
| 15.17 | **[Ventas 1]** «Siguiente» → **«Recogido»** → mira el «Resumen». | — | Subtotal **50.00**; IVU **0.50** (solo el municipal: el estatal está exento); «Sin cargo» de envío; Total **50.50**. | |
| 15.18 | **[Ventas 1]** «Siguiente» → nombre `PRUEBA Autoriza` y firma → **«Enviar pedido»** → contraseña → **«Enviar pedido»**. | Tu contraseña | «Pedido enviado» con OV-… (anótalo como **I1**). | |
| 15.19 | **[Ventas 1]** «Ver en Órdenes de venta». | — | Estatus «Solicitada», insignia «Recogido», línea con Pedido 10 y Reservado 10, **precio 5.00**, y el chip «Precio especial». Muestra **«Ruta de venta · Vendedor»**: `PRUEBA-RUTA INT` · Ventas 1 (copiado al solicitar). En la lista de Ventas, columna **«Cadena»**: `PRUEBA-CADENA INT`. | |
| 15.20 | **[Oficina]** **Modificación con autorización:** abre I1 → «Modificar orden». Sube `PRUEBA-INT-1` a **12**. En «Autorización»: nombre `PRUEBA Cliente INT`, cargo `Compras`, «Cómo autorizó» «Por correo», motivo `Pidió dos más`, adjunta `autorizacion-cliente-PRUEBA.png`. «Siguiente». | 12 | «Vista previa»: «Total antes» **50.50** → «Total después» **60.60**; «Qué pasa en el almacén»: nada que deshacer. No pide segunda aprobación. | |
| 15.21 | **[Oficina]** Pulsa **«Guardar la modificación»**. | — | «Modificación n.º 1 aplicada.» Reservado 12. En «Modificaciones»: n.º 1, «Autorizó (cliente)» `PRUEBA Cliente INT`; «Ver detalle» muestra la evidencia. Productos e inventario: Reservado 12, Disponible 88. | |
| 15.22 | **[Almacén]** **Recolección y despacho:** Almacén → Recolección y empaque → busca I1 → ficha → **«Despachar»** → deja 12 → «Despachar». | — | La ficha muestra «Por sacar 12». «Despacho EMP-… creado: el inventario salió del almacén.» (anótalo como **EI**). **Variante con entrega configurada:** en «¿Qué sigue…?» elige «Decidirlo después»; luego «Empacar» (tipo de servicio, consignatario, paquete) → «Empacada: se creó el envío …»; en el despacho de I1 elige «Retiro» solo si no hay entrega. | |
| 15.23 | **[Almacén]** «¿Qué sigue con lo despachado?» → **«Retiro: el cliente lo recoge (listo)»**. | — | La orden pasa a **«Despachada»**; Despachado = 12. | |
| 15.24 | **[Administrador]** **Kárdex de movimientos** y Productos e inventario. | — | **Dos** movimientos «Despacho» de `PRUEBA-INT-1` (**-10** y **-2**: la reserva original y la que agregó la modificación) que suman **-12**, origen «Recolección EMP-…». Total **88**, Reservado «—». | |
| 15.25 | **[Administrador]** **Factura:** Contabilidad → Facturación → «Nueva corrida» → cliente `PRUEBA-INT 1` → **«Generar»**. | — | «Corrida #N» con la factura en borrador y «Total de la corrida: 60.60». | |
| 15.26 | **[Administrador]** «Marcar como revisada» → «Aprobar y emitir» → contraseña. | Tu contraseña | «Corrida #N revisada.» y «Corrida #N aprobada: facturas emitidas.» Factura «Emitida» (anota FAC-… como **FI**). | |
| 15.27 | **[Administrador]** **Exportar a QuickBooks:** Contabilidad → Ventas → pestaña «QuickBooks». | — | «Facturas por pasar a QuickBooks» con FI («Órdenes: OV-…» de I1), cliente `PRUEBA-INT 1` y total 60.60. «ver datos»: cliente nuevo `PRUEBA-INT 1` y producto nuevo `PRUEBA-INT-1`. | |
| 15.28 | **[Administrador]** «Exportar a QuickBooks» → «Exportar y bajar el archivo». | — | Se baja el `.iif`. Su factura (estructura de 6.14) trae un `TRNS` `INVOICE` con monto **60.60** (positivo) y `DOCNUM` = FI; un `SPL` de `PRUEBA-INT-1` con cantidad `-12`, precio `5.00` y monto `-60.00`; y el `SPL` del IVU (`Sales Tax Payable`, `IVU`, `AUTOSTAX`) por `-0.60`; antes salen `!INVITEM`/`INVITEM` de `PRUEBA-INT-1` y `!CUST`/`CUST` de `PRUEBA-INT 1` (nuevos). Suma 0.00. «¿Ya importaste estas 1?» | |
| 15.29 | **[Oficina — paso manual externo, en QuickBooks Desktop de PRUEBA]** Archivo › Utilidades › Importar › Archivos IIF…. Anota el resultado. Después, en Teikem: **«Sí, ya están (1)»** (o «Todavía no» si no se importó). | — | Con «Sí, ya están (1)»: FI sale de la lista y aparece en «Ver las ya pasadas». | |
| 15.30 | **[Supervisor de ventas]** **Análisis de ventas → «Por ruta»**, «Mes» = mes actual. | — | `PRUEBA-RUTA INT` aparece con venta **60.00** (producto, sin IVU), con **Titular Ventas 1**; al desplegarla muestra a Ventas 1. «Totales y conciliación»: **«Diferencia por revisar» 0.00**. Si sale en cero, revisa la «Fecha de corte» en Configuración → Ajustes y el aviso «Para que el análisis cuadre falta:». | |
| 15.31 | **[Supervisor de ventas]** Pestaña **«Por cadena»**. | — | `PRUEBA-CADENA INT` con **60.00** y, al desplegar, `PRUEBA-INT 1`. «Conciliación»: «Diferencia» **$0.00**. | |
| 15.32 | **[Supervisor de ventas]** Pestaña **«Movimiento de productos»**, grupo «Inventario y cobertura». | — | `PRUEBA-INT-1`: **12** unidades vendidas en el mes; «Existencia hoy» **88**; «Disponible» 88. | |
| 15.33 | **[Supervisor de ventas]** Pestaña **«Gráficos»**. | — | Los cinco gráficos dibujan; «Venta por mes» incluye la venta del mes actual. | |
| 15.34 | **[Consulta]** Abre I1 en Ventas. | — | Ve la orden, su historial de modificaciones y las facturas, pero **no** ve «Modificar orden», «Despachar» ni «Cancelar orden». | |
| 15.35 | **[Todos los pasos nuevos]** Revisa idioma (es/en), tema (claro/oscuro) y ancho de 360 px en: la ficha del cliente (precios especiales, documentos, impuestos, ruta), la ventana «Modificar orden» y «Por ruta» / «Por cadena». | — | Todo traducido; legible en ambos temas; sin scroll horizontal de página a 360 px. | |

---

# PARTE 4 — Numeración de los documentos de la compañía (Lotes 250 a 253)

## Libreto 16 — Lotes 250 a 253: numeración de los documentos de la compañía

**Objetivo:** cambiar el patrón de numeración de la **orden de compra** (con fecha y reinicio anual) y de la **orden de venta** (con fecha y `{client}` y reinicio mensual); ver el **ejemplo en vivo**; provocar los errores a propósito; ver que el consecutivo es **por cliente**; subir el **siguiente número** (y ver que no baja: 409); **restablecer**; y comprobar que los documentos ya creados conservan su número y que la factura de Facturación sigue `FAC-#####`.
**Pantalla:** **Sistema → Ajustes de la compañía → pestaña «Numeración»**. Manual: capítulo 58 y [L253](../manual/frontend/l253-numeracion.md).
**Quién:** [Administrador] (tiene `admin.tenant`: cambia, sube el siguiente número y restablece, y **confirma su identidad con la contraseña**; ver 1.1), [Ventas 1] (crea las órdenes de venta), [Consulta] (caso de permisos). **Esto cambia la numeración de la compañía de pruebas:** al terminar, **restablece** (paso 16.22) para no estorbar a los demás libretos. Los números ya gastados no se recuperan.
**Datos:** clientes `PRUEBA-FARM 1` y `PRUEBA-FARM 2` (anota el «Núm. {código}» que sale al escogerlos en el asistente: el libreto los llama **CODIGO1** y **CODIGO2**). Los ejemplos suponen que hoy es el año **AAAA**, el mes **MM** y que **aa** son sus dos últimos dígitos: **cámbialos por la fecha real de la compañía** (Puerto Rico por omisión). **Haz este libreto después del libreto 15 y antes de repetir cualquier otro** (así la orden de compra PI y la orden de venta I1 ya existen y se ve que conservan su número).
**Qué no se prueba aquí:** el envío con formato propio del cliente con `{consignee}` y la factura del cliente `FCL-` (Advance Solutions no tiene entrega ni consignatarios configurados): están en el **libreto 12 del libreto de Almacén** (Advance Depot).

| # | Quién y qué hace | Con qué datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 16.1 | **[Consulta]** Mira el menú **Sistema**. Si ves **«Ajustes de la compañía»**, ábrelo. | — | No tiene `settings.view` ni `admin.tenant`: no debe ver **«Ajustes de la compañía»** ni la pestaña «Numeración». Si la ve, **anótalo en el anexo C** (hallazgo de permisos). | |
| 16.2 | **[Administrador]** Abre **Sistema → Ajustes de la compañía** y pulsa la pestaña **«Numeración»** (está después de «Operación»). | — | Aviso «Los documentos ya creados conservan su número; el cambio vale para los nuevos.» + «Guardar, subir el siguiente número o restablecer le pide confirmar su identidad.» Panel **«Comodines del patrón»** y una tabla por grupo: «Compras», «Almacén», «Ventas», «Facturación»… (solo los de módulos encendidos). Columnas **Documento, Patrón, Ejemplo, Reiniciar el consecutivo, Siguiente número, Acciones**. | |
| 16.3 | **[Administrador]** Abre «Ver u ocultar la explicación de los comodines». | — | Los comodines con su ejemplo de ahora: `{yyyy}` año de 4 dígitos (el año de hoy), `{yy}`, `{MM}` mes, `{dd}` día, `{HH}` hora (00 a 23), `{mm}` minuto, `{ss}` segundo, `{client}` «Código del cliente» (`CLIENTE1`) y `{consignee}` «Código del consignatario» (`C0457`). La hora es la **de la compañía**, no la de tu navegador. | |
| 16.4 | **[Administrador]** Mira las filas **«Orden de compra»** y **«Orden de venta»**. | — | «Orden de compra»: «De fábrica: PO-#####», sin comodines de persona, patrón `PO-#####`, «Nunca». «Orden de venta»: «De fábrica: OV-#####» y **«admite {client} y {consignee}»**. Ninguna dice «Personalizado». El ejemplo es el **siguiente número real** (el mismo que «Siguiente número»). Anótalos como **NP0** y **NV0**. | |
| 16.5 | **[Administrador]** En la fila «Orden de compra», haz clic en el «?» del patrón. | — | La ayuda lista **solo** los comodines que ese documento admite (fecha y hora, **sin** `{client}` ni `{consignee}`). | |
| 16.6 | **[Administrador]** **Ejemplo en vivo:** en «Orden de compra» escribe el patrón y elige el reinicio. | Patrón `PO-{yyyy}-#####` · Reiniciar: «Cada año» | Medio segundo después de dejar de teclear, el **Ejemplo** dice **`PO-AAAA-00001`** (el año nuevo empieza en 1). La fila muestra **«Guardar»** y **«Descartar»**. Sin error. | |
| 16.7 | **[Administrador]** Pulsa **«Descartar»**. | — | Vuelve `PO-#####`, «Nunca» y el ejemplo de NP0; desaparecen «Guardar» y «Descartar» («Sin cambios por guardar.»). | |
| 16.8 | **[Administrador]** **Error 1, comodín desconocido:** patrón `PO-{zz}-#####`. | `{zz}` | Bajo el patrón, en rojo: «El comodín {zz} no existe. Use {yyyy}, {yy}, {MM}, {dd}, {HH}, {mm}, {ss}, {client} o {consignee}.» (**HTTP 400**, campo `pattern`; el ejemplo no se dibuja o no cambia). | |
| 16.9 | **[Administrador]** **Error 2, reinicio sin año:** patrón `PO-#####` y reinicio **«Cada año»**. | — | Bajo «Reiniciar el consecutivo»: «Para reiniciar cada año el patrón debe llevar {yyyy} o {yy}.» con el botón **«Usar «Nunca»»** (**HTTP 400**, campo `resetPeriod`). Pulsa **«Usar «Nunca»»**: el error desaparece. | |
| 16.10 | **[Administrador]** **Error 3, cliente en un documento sin cliente:** patrón `PO-{client}-#####`. | — | «El documento «Orden de compra» no tiene cliente; no puede llevar {client}.» (**HTTP 400**). | |
| 16.11 | **[Administrador]** **Error 4, demasiado largo:** patrón `COMPRAS-DEL-ALMACEN1-{yyyy}{MM}{dd}{HH}{mm}{ss}-#####`. | — | «Con ese patrón el número queda de 41 caracteres (resuelto: COMPRAS-DEL-ALMACEN1-…-00001); el máximo es 40.» (**HTTP 400**). Quita el `1` de ALMACEN: ya no da error. | |
| 16.12 | **[Administrador]** **Error 5, sin dígitos y con carácter raro:** patrón `PO-{yyyy}` (sin `#`) y luego `PO $-#####`. | — | «El patrón debe incluir al menos un '#' para el consecutivo.» y «Carácter no permitido en el patrón: ' '. Use letras, dígitos y - _ / . # @.» (el carácter es el primero que no vale: el espacio). **HTTP 400.** | |
| 16.13 | **[Administrador]** Deja la orden de compra con **`PO-{yyyy}-#####`** y **«Cada año»** y pulsa **«Guardar»**. | — | Se abre **«Confirme su identidad»** (contraseña genérica de 1.1 y, si el ambiente lo pide, el código MFA). Al confirmar: «Numeración de «Orden de compra» guardada.» La fila queda con la etiqueta **«Personalizado»** y el botón **«Restablecer»**. | |
| 16.14 | **[Administrador]** Mira la orden de compra **PI** del libreto 15 (Contabilidad → Compras). | — | **Conservan su número** (`PO-0000N`): el cambio vale para los nuevos. | |
| 16.15 | **[Administrador]** **Orden de compra nueva:** si todavía no hiciste el libreto 15, hazlo ahora (paso 15.3: sale con el patrón nuevo). Si ya lo hiciste, importa otra orden por el mismo camino de 15.2 y 15.3 con un archivo nuevo de `datos-libreto/`, o anota «no probado». | — | La orden nueva sale **`PO-AAAA-00001`** (anótala como **NP1**; la siguiente sería `PO-AAAA-00002`). El contador de siempre (el de PO-0000N) no se movió. | |
| 16.16 | **[Administrador]** **Orden de venta con fecha y cliente:** en la fila «Orden de venta» escribe `OV-{client}-{yy}{MM}-###` y deja «Nunca». | — | El ejemplo dice **`OV-CLIENTE1-aaMM-001`** con la etiqueta **«Con códigos de muestra»**; «Siguiente número» dice **«Por cliente: cada cliente lleva su propia cuenta.»** y no se puede editar. Aparece el botón **«Usar «Cada mes»»** (el patrón lleva año y mes): púlsalo. | |
| 16.17 | **[Administrador]** **Guardar** y confirma la identidad. | — | «Numeración de «Orden de venta» guardada.» «Personalizado». | |
| 16.18 | **[Ventas 1]** Haz un pedido con el asistente **como en el libreto 4** (cliente `PRUEBA-FARM 1`, `PRUEBA-C` × 1, «Recogido») y **solo hasta el paso 2** (no hace falta enviarlo): mira el «Borrador OV-…». Luego haz lo mismo con `PRUEBA-FARM 2`, y otra vez con `PRUEBA-FARM 1`. | `PRUEBA-FARM 1`, `PRUEBA-FARM 2`, `PRUEBA-FARM 1` | Los borradores salen **`OV-CODIGO1-aaMM-001`**, **`OV-CODIGO2-aaMM-001`** (cada cliente empieza en 1: cuenta por cliente) y **`OV-CODIGO1-aaMM-002`**. Anótalos como **NV1, NV2, NV3**. Con «Borrar orden» puedes quitar los borradores (los números no se reutilizan). | |
| 16.19 | **[Administrador]** Mira la orden **I1** (libreto 15) y la V1 (libreto 4) en la lista de Ventas. | — | **Conservan su número** (`OV-0000N`). | |
| 16.20 | **[Administrador]** **Siguiente número hacia arriba:** en «Orden de compra», columna «Siguiente número», escribe **100** y pulsa **«Subir»**; confirma la identidad. | `100` | «El siguiente número de «Orden de compra» ahora es 100.» El ejemplo dice `PO-AAAA-00100`. | |
| 16.21 | **[Administrador]** **Hacia abajo:** escribe **50**; después **0**. | `50`, `0` | Con 50: «No puede ser menor que el siguiente actual (100).» y **no** aparece «Subir». Con 0: «Escriba un número entero de 1 o más.» **[Equipo técnico, opcional]** `PUT /api/v1/tenant/numbering/PURCHASE/next-number` con `{"nextValue": 50}` → «El siguiente número no puede ser menor que el último emitido (PO-AAAA-00099).» **HTTP 409**; con `{"nextValue": 0}` → «El siguiente número debe ser 1 o más.» **HTTP 400**; sin haber confirmado la identidad → «Esta acción requiere reautenticación reciente (AAL2).» **HTTP 403**. | |
| 16.22 | **[Administrador]** **Restablecer:** en «Orden de compra» pulsa **«Restablecer»**. | — | Diálogo «¿Restablecer «Orden de compra»?» con «Vuelve al patrón de fábrica PO-##### y a reiniciar «Nunca». El consecutivo sigue donde iba y los documentos ya creados conservan su número.» Al confirmar (y confirmar la identidad): ««Orden de compra» volvió al patrón de fábrica.» (el nombre va entre comillas angulares) La etiqueta «Personalizado» desaparece, el patrón es `PO-#####` y «Siguiente número» muestra el contador de siempre (el de antes del paso 16.13). **Haz lo mismo con «Orden de venta».** | |
| 16.23 | **[Administrador]** Mira la fila **«Factura»** del grupo **Facturación**. | — | «De fábrica: FAC-#####» y «admite {client}» (**no** `FCL-`: esa es la «Factura del cliente (del envío)», del grupo Transporte, que solo sale con transporte). Si hiciste una corrida de facturación (libreto 6), su factura sigue siendo `FAC-…`. | |
| 16.24 | **[Administrador]** **Revisión de idioma, tema y ancho:** cambia a **inglés**, a **oscuro** y a **360 px**. | — | Inglés: pestaña **«Numbering»**, columnas «Document, Pattern, Example, Restart the sequence, Next number, Actions», opciones «Never, Every year, Every month, Every day», «Factory: PO-#####», «Custom», «Restore», aviso «Documents already created keep their number; the change applies to new ones.» Oscuro: textos legibles. 360 px: cada documento es una tarjeta, **sin scroll horizontal**. (Los mensajes de error del servidor siguen en español: es por diseño.) | |

---

## Anexo A — Estatus que debes ver (referencia rápida)

| Qué | Estatus (en pantalla) | Cuándo |
|---|---|---|
| **Orden de compra** | Borrador · Enviada · Recibida parcial · Recibida · Cancelada | Importada con «Completada» nace **Enviada**; **Recibida** al confirmar el recibo completo. |
| **Estado frente a QuickBooks** (orden de compra) | Por pasar · Exportada, por confirmar · En QuickBooks · Vino de QuickBooks · No se pasa | «Vino de QuickBooks» (importada de QuickBooks) **nunca** se exporta ni se marca. Exportar no marca: marca «Sí, ya están». |
| **Recibo** | Descargando · Completado · Completado con diferencia · Acomodado (y «Discrepancia» si recibes de más) | En almacén «Directo a posición» pasa a **Acomodado** al confirmar. |
| **Orden de venta** | Borrador · Solicitada · Despachada parcial · Despachada · Cancelada | Solicitada reserva el inventario; Despachada al sacar todo. |
| **Despacho de una orden** (tabla «Despachos de la orden») | Despachado · Con entrega · Deshecho | «Decidirlo después» deja la recolección «Recolectada» (se puede deshacer); «Retiro» la da por salida. |
| **Recolección (EMP)** | Recolectada · Empacada · Eliminada | «Empacada» exige envío; se reabre con `warehouse.reopen-pack`. |
| **Corrida de facturación** | Borrador · Revisada · Aprobada | «Aprobar y emitir» pide la contraseña y deja las facturas «Emitidas». |
| **Factura frente a QuickBooks** | Por pasar · Exportada, por confirmar · En QuickBooks | «Sí, ya están» la saca de «Facturas por pasar a QuickBooks». |
| **Persona en una ruta** | Vigente · Cerrada · Anulada | «Cerrar» deja historial; «Anular» es para errores de captura. |
| **Precio especial** | Vigente · Programada · Vencida · Borrador | Las vencidas solo salen con «Ver también los vencidos». |
| **Documento del cliente** | Vigente · Por vencer · Vencido · Renovado · Falta «hasta» · Sin vigencia | «Por vencer» dentro del primer aviso (30 días por omisión). |
| **Exención de IVU** | Vigente · Programada · Vencida · De baja · Documento retirado | «Documento retirado»: ya no exime nada. |
| **Período de exención por temporada** | Programado · Vigente · Terminado · De baja | Solo se mueve la fecha final o se da de baja. |
| **Modificación de una orden** | Pendiente de aprobación · Aplicada · Rechazada · Retirada | Con segunda aprobación queda pendiente y **no se aplica nada**. |

## Anexo B — Mensajes de error que conviene provocar a propósito (con su código HTTP)

**Verificado contra el código el 2026-11-30:** el texto de cada mensaje y su código HTTP se confirmaron en el código del servidor (el código sale de la excepción que se lanza: `NotFoundException` = 404, `ValidationException` = 400, `ConflictException` = 409, `StatusRuleException` = 422, `ForbiddenException` = 403). Un **403 sin mensaje** es el que da el propio endpoint cuando falta el permiso de la ruta (`[RequirePermission]`); el texto «Falta el permiso '…'.» solo aparece cuando una acción del servicio revisa el permiso por dentro (por ejemplo `sales.view` en la vista previa de avisos y `sales.tax` al guardar un IVU manual). Cuando la pantalla impide el caso, la fila lo dice: el código HTTP solo se ve llamando al API.

| Libreto y paso | Cómo provocarlo | Mensaje esperado | HTTP |
|---|---|---|---|
| 1.15 | Alta de producto con SKU repetido | «Ya existe un producto con ese SKU para ese dueño.» | 409 |
| 2.7 | «Revisar» sin archivo (en pantalla el botón está apagado; solo por API) | «Elija el archivo a importar.» | 400 |
| 2.9 | Orden con un producto que no existe | «Falta el producto PRUEBA-NOEXISTE: dé de alta el producto con ese SKU y vuelva a importar.» (aviso en la revisión) | 200 |
| 5.6 | Despachar más de lo reservado | «No se puede despachar más de lo reservado: PRUEBA-C tiene 10 reservadas.» | 409 |
| 6.20 | Exportar sin facturas por pasar | «No hay facturas por pasar a QuickBooks.» | 422 |
| 7.16 | Archivo de compras en el campo de ventas | «El archivo … es un reporte de compras pero se indicó como de ventas.» | 400 |
| 8.6 | `{orderDetail}` en el asunto | «La variable {orderDetail} es un bloque y solo puede ir en el texto, no en el asunto.» | 400 |
| 8.13 | Vista previa con una orden que no existe | «Orden de venta 'OV-99999' no encontrada.» | 404 |
| 8.14 | Vista previa con orden real sin `sales.view` | «Falta el permiso 'sales.view'.» (aquí sí trae mensaje: lo escribe el servicio de avisos) | 403 |
| 9.3 | Ruta con nombre repetido | «Ya hay una ruta activa con ese nombre.» | 409 |
| 9.9 | Titular que ya es titular | «La persona ya es titular de esta ruta.» | 409 |
| 9.10 | Titular que se pone de apoyo | «La persona es la titular de esta ruta: cierre su asignación antes de ponerla de apoyo.» | 409 |
| 9.11 | Apoyo repetido | «La persona ya es apoyo de esta ruta.» | 409 |
| 9.12 | Cerrar con fecha futura | «La fecha de cierre no puede ser futura.» | 400 |
| 9.14 | Representante sin usuario | «Escoja el usuario del representante: el vendedor siempre es un usuario de Teikem.» | 400 |
| 9.17 | Vendedor preferido en cliente sin ruta (en pantalla el campo está apagado; solo por API) | «El cliente necesita una ruta antes de asignarle un vendedor preferido.» | 400 |
| 10.4 | Cadena con nombre repetido | «Ya hay una cadena activa con ese nombre.» | 409 |
| 10.15 | Alta por nombre con menos de 3 letras | «Escriba al menos 3 letras del inicio del nombre.» | 400 |
| 10.16 | Desactivar cadena con clientes | «La cadena tiene 3 clientes activos: quítelos de la cadena antes de desactivarla.» | 409 |
| 11.3 | Plantilla sin columnas | «Indique al menos una columna.» | 400 |
| 11.4 a 11.7 | Plantilla sin columnas obligatorias | «La plantilla debe incluir la columna documentNumber / sku / quantity.» y «La plantilla debe indicar el proveedor: en la columna supplier o como valor fijo.» | 400 |
| 11.8 | Delimitador de dos caracteres | «El delimitador debe ser un solo carácter (p. ej. ',' o ';'), distinto de comilla y salto de línea.» | 400 |
| 11.10 | Nombre de plantilla repetido | «Ya existe una plantilla de importación con ese nombre.» | 409 |
| 11.12 | Mismo SKU con costos distintos / fecha ilegible | «El producto PRUEBA-C viene en varias líneas de la orden con costos distintos (…); corrija el archivo para que todas lleven el mismo costo.» · «La fecha «abc» (orderDate) no es válida: use AAAA-MM-DD o MM/DD/AAAA.» | 200 (aviso) |
| 11.27 | Exportar una orden «En QuickBooks» | «La orden de compra PO-… ya está en QuickBooks; para volver a exportarla, quítele la marca.» | 409 |
| 11.27 | Exportar o marcar una orden que vino de QuickBooks | «La orden de compra PO-… vino de QuickBooks: no se exporta ni se marca.» | 422 |
| 11.27 | «Sí, ya están» de una orden que nunca salió | «La orden de compra PO-… no ha salido en ningún archivo de QuickBooks; para marcarla a mano use «Marcar como en QuickBooks».» | 422 |
| 11.28 | Cuenta de QuickBooks de 160 caracteres | «El nombre de una cuenta de QuickBooks no puede pasar de 159 caracteres.» | 400 |
| 11.29 | Exportar sin `purchasing.quickbooks` | (sin mensaje: respuesta vacía del servidor) | 403 |
| 12.6 | Precio especial con «hasta» pasado | «La fecha «hasta» ya pasó: un precio especial nuevo tiene que valer hoy o después.» | 400 |
| 12.6 | Precio especial en 0 | «El precio especial debe ser mayor que cero (hasta 4 decimales).» | 400 |
| 12.6 | Precios que se cruzan | «La lista se cruza con «…» en las mismas fechas y para los mismos clientes o cadenas en: …» | 409 |
| 12.18 | Quitar al último cliente de una oferta «Incluir» | «Una oferta «solo para» los escogidos necesita al menos un cliente o una cadena: agregue otro antes de quitar el último, o desactive la oferta.» | 409 |
| 12.22 | Desactivar cadena con precios u ofertas vigentes | «La cadena tiene precios especiales u ofertas publicados y vigentes (N listas de precios y M ofertas): quítela de ellos antes de desactivarla.» | 409 |
| 12.23 | Escribir precios especiales sin `sales.pricelist` | (sin mensaje: respuesta vacía del servidor) | 403 |
| 13.2 | Documento de un tipo con vigencia sin «hasta» | «Este tipo de documento lleva vigencia: escriba la fecha «hasta».» | 400 |
| 13.6 | Quitar un documento que respalda una exención vigente | «Este documento respalda una exención de IVU vigente: dé de baja la exención en Impuestos antes de quitarlo.» | 409 |
| 13.7 | Cambiar vigencia de ese documento sin `tax.manage` | «Este documento respalda una exención de IVU: cambiar su número o su vigencia exige el permiso de impuestos (tax.manage).» | 403 |
| 13.12 | Exención que nacería vencida | «La fecha «hasta» ya pasó: la exención nacería vencida.» | 400 |
| 13.18 | Período sin nombre / sin selección / con fecha final pasada | «Escriba el nombre del período de exención.» · «Escoja al menos una categoría o un producto.» · «La fecha final no puede quedar antes de hoy.» | 400 |
| 13.22 | Mover el «desde» de un período ya empezado | «El período ya empezó: solo se le puede cambiar la fecha final o darlo de baja.» | 409 |
| 13.24 | Umbral fuera de rango o repetido | «Cada umbral es un número entero de días entre -365 y 365 (positivo = antes de vencer, 0 = el día, negativo = después).» · «Hay un umbral repetido.» | 400 |
| 13.32 | Bandeja para «Documentos por vencer» (por API) | «El aviso de documentos por vencer solo sale por correo.» | 400 |
| 14.4 | Modificación sin quién autorizó, sin cómo, sin motivo | «Indique quién autorizó el cambio en el cliente.» · «Indique cómo autorizó el cliente (por teléfono, por correo, en persona o por mensaje).» · «Indique el motivo de la modificación.» | 400 |
| 14.5 | Fecha de autorización futura | «La fecha de la autorización no puede ser futura.» | 400 |
| 14.10 | Modificación sin cambios | «Indique al menos un cambio.» | 400 |
| 14.11 | Quitar todas las líneas | «No se pueden quitar todas las líneas: para eso cancele la orden.» (en pantalla: bloqueo de la vista previa, sin código; el 422 es al guardar por API) | 422 |
| 14.15 | Precio distinto del de lista sin `sales.price` | «Cambiar el precio exige el permiso de precios (sales.price).» | 403 |
| 14.16 | Evidencia obligatoria sin adjunto | «Adjunte la evidencia de la autorización del cliente (captura del correo o del mensaje): es obligatoria para este cliente.» | 400 |
| 14.26 | Cambiar una línea empacada sin reabrir | «PRUEBA-C está en el empaque EMP-…: para cambiarla marque «Reabrir el empaque» (permiso warehouse.reopen-pack).» (en pantalla: bloqueo de la vista previa; el 422 es al guardar por API) | 422 |
| 14.28 | Reabrir el empaque sin motivo | «Indique el motivo para reabrir el empaque.» | 400 |
| 14.30 | Cambiar una orden que ya salió completa | «La orden ya salió completa: solo se le puede añadir con una orden interna de adición.» (en pantalla: ventana de aviso al abrir «Modificar orden»; el 422 es al guardar por API) | 422 |
| 14.32 | Cancelar una orden con adiciones abiertas | «La orden tiene adiciones abiertas (OV-…): cancélelas o despáchelas antes de cancelar esta.» | 422 |
| 14.34 | Cambiar una orden ya facturada | «La orden ya está facturada: solo se le puede añadir. Quitar o bajar se hace con una nota de crédito.» (en pantalla: ventana de aviso; el 422 es al guardar por API) | 422 |
| 14.39 | Otra modificación con una pendiente | «La orden ya tiene una modificación por aprobar (n.º N): apruébela, recházela o retírela antes de registrar otra.» | 409 |
| 14.42 | Aprobar la modificación que registraste tú | «La segunda aprobación la da otra persona: quien registró la modificación no puede aprobarla.» | 403 |
| 14.45 | Rechazar sin nota | «Indique por qué se rechaza la modificación.» | 400 |
| 14.47 | Aprobar después de que la orden cambió | «La orden cambió desde que se registró la modificación (se despachó, se facturó, se empacó o se modificó): recházela y registre otra.» | 409 |
| 14.51 | IVU manual sin `sales.tax` (al guardar la modificación por API) | «Falta el permiso 'sales.tax'.» | 403 |
| 14.53 | IVU manual fuera de 0 a 100 % / sin motivo | «El IVU de la línea debe estar entre 0 y 100 %.» · «Indique el motivo del IVU manual.» | 400 |
| 14.61 | Eliminar una recolección ya facturada | «La recolección EMP-… ya está facturada (FAC-…): no se puede deshacer.» | 409 |

## Anexo C — Registro de hallazgos (llénalo mientras pruebas)

**Formato de la captura y de la anotación**
1. Toma la captura de **toda la ventana del navegador** (que se vea la dirección, la cinta TEST y el idioma); **tapa** contraseñas, PIN y cualquier dato real.
2. Nómbrala `LIB-<libreto>-<paso>-<aaaammdd>.png` (por ejemplo `LIB-14-14.26-20261130.png`).
3. En la tabla anota el número de paso, **qué esperabas** (copiado de la columna "Resultado esperado"), **qué pasó**, el **texto exacto** que viste (copia y pega si puedes) y el **código HTTP** si lo viste en F12.
4. Gravedad: **bloquea** (no puedes seguir), **molesta** (se puede seguir pero está mal), **texto** (ortografía, traducción o mensaje distinto).
5. Apunta también el **usuario** con el que lo viste, el **idioma** y el **tema** (claro/oscuro) y el **ancho** si fue un problema de pantalla.

| # | Libreto y paso | Usuario / idioma / tema / ancho | Qué esperaba | Qué pasó (con captura) | Gravedad (bloquea / molesta / texto) |
|---|---|---|---|---|---|
| 1 | | | | | |
| 2 | | | | | |
| 3 | | | | | |
| 4 | | | | | |
| 5 | | | | | |

## Anexo D — Tabla de números de documento por letra

Los números salen solos. Anota el que te toque; los libretos los llaman por su letra.

| Letra | Documento | Número real |
|---|---|---|
| Q1, Q2 | Órdenes de compra importadas de QuickBooks (PRUEBA-OC-001 y PRUEBA-OC-002) | PO-_____ / PO-_____ |
| R1, R2 | Recibos contra Q1 y Q2 | REC-_____ / REC-_____ |
| V1 | Orden de venta del libreto 4 (kit y producto suelto, retiro) | OV-_____ |
| E1 | Recolección (despacho) de V1 | EMP-_____ |
| F1 | Factura de V1 (libreto 6) y corrida | FAC-_____ · Corrida #_____ |
| V2, V3, V4 | Órdenes del libreto 8 (sin regla, con regla, cliente sin correo) | OV-_____ / OV-_____ / OV-_____ |
| V5 | Orden del libreto 9 (vendedor) | OV-_____ |
| T1, T2 | Órdenes de compra del libreto 11 (plantilla) | PO-_____ / PO-_____ |
| V6 | Borrador del libreto 12 (origen del precio) | OV-_____ |
| M1 | Orden modificada «sin recolectar» (libreto 14) | OV-_____ |
| M2, E2a, E2b | Orden «recolectada» y sus dos recolecciones | OV-_____ · EMP-_____ · EMP-_____ |
| M3, E3 | Orden «empacada» y su recolección | OV-_____ · EMP-_____ |
| M4, A4, F4 | Orden «ya salida», su adición y la factura de la adición | OV-_____ · OV-_____ · FAC-_____ |
| M5 | Orden de la segunda aprobación | OV-_____ |
| M6 | Orden del IVU manual | OV-_____ |
| M7 | Orden para «Cuando el usuario decida» | OV-_____ · FAC-_____ |
| PI, RI, I1, EI, FI | Libreto 15: orden de compra, recibo, orden de venta, recolección, factura | PO-_____ · REC-_____ · OV-_____ · EMP-_____ · FAC-_____ |
| NP1, NV1 a NV3 | Libreto 16: orden de compra con el patrón nuevo y borradores de orden de venta por cliente | PO-_____ · OV-_____ ×3 |


## Anexo E — Qué este libreto **no** prueba (y por qué)

- **Entrega real de correos a clientes.** En TEST todo correo se desvía a `teikem@cerevelo.com`; lo que se prueba es la vista previa, el registro y lo que el dueño ve en ese buzón. Tampoco se prueba SMS ni push.
- **QuickBooks Desktop real.** Los pasos de «importar el archivo en QuickBooks» (facturas y órdenes de compra) los hace la oficina en una copia de prueba y solo se anota el resultado; Teikem no se conecta a QuickBooks.
- **Portal y app del cliente.** Ni la cadena, ni los precios especiales, ni los documentos con vigencia, ni las modificaciones se muestran ahí: no hay nada que probar.
- **App móvil de almacén** (recibir, acomodar y despachar con el aparato): ver `docs/pruebas/libreto-almacen.md`.
- **Entrega y transporte** (tipos de servicio, tarifas, consignatarios, viajes): solo se mencionan las variantes con «Empacar» (14C, 14D y 15.22) y solo si la compañía de pruebas tiene entrega configurada. Advance Solutions todavía **no** tiene entrega configurada.
- **Crédito excedido** al subir el total de una orden (`credit_exceeded` y `orders.credit_override`).
- **Exención de IVU vencida en pantalla** (el aviso «venció el …: se cobrará el IVU.»), reactivar exenciones y la exención de producto por temporada **con categorías** (solo se prueba con un producto escogido).
- **Avisos por reglas** de «Orden de venta modificada», «Adición a una orden de venta», «Empaque reabierto» y «Modificación de orden de venta por aprobar», y el aviso del cliente de «Documentos por vencer» con «Avisar al cliente» encendido (se deja apagado a propósito).
- **Facturación «Al entregar»** con facturación real; y con «Cuando el usuario decida», el permiso de deshacer una recolección ya facturada.
- **Concurrencia y atomicidad** (dos personas modificando a la vez, fallas a medias): las cubren las pruebas automáticas, no una persona con un navegador.
- **Notas de crédito y devoluciones** de las órdenes modificadas o facturadas.
- **Productos con lote o serie**, varios almacenes y recibo «Con acomodo» a fondo (ver el libreto de almacén).
- **Importar el historial de QuickBooks «de verdad»** en una base que se quiera conservar: se prueba solo la simulación.
- **Rendimiento y volumen** (por ejemplo el alta por nombre con unos 700 clientes reales: la hará el dueño en una copia, nunca en TEST).
- **Kemi** (el asistente) y los idiomas o temas de pantallas que no son nuevas.

## Anexo F — Qué sigue pendiente de validar

| # | Pendiente | Qué falta y qué hacer mientras tanto |
|---|---|---|
| 1 | **Archivo IIF de órdenes de compra (`PURCHORD`) contra el QuickBooks de Solutions** | El archivo se construyó con la especificación IIF y se comprobó que cada transacción suma 0.00, pero **nunca se ha importado en un QuickBooks Desktop real**: **falta el archivo de empresa (la copia de la compañía) de QuickBooks de Solutions**, que debe aportar el dueño. Si QuickBooks lo rechaza o lo asienta distinto, lo primero que se ajusta son los signos, las cuentas y la fecha de entrega, en un solo lugar del código. **El resultado que anotes en 11.20 y 15.7 es lo que falta.** Mientras tanto, para lo histórico usa «Marcar todas» y exporta con «Incluir proveedores y productos nuevos» apagado hasta confirmar los nombres. |
| 2 | **Confirmación del contador sobre los certificados de IVU** | Falta confirmar qué certificados eximen el IVU **estatal** (el tipo de documento no fija el alcance: lo escoge quien aplica la exención), si el «certificado de revendedor» debe llevar vigencia, y si algún caso necesita otro trato (por ejemplo precios con el IVU incluido). Mientras tanto, el IVU se calcula sobre el precio que se cobra y la exención se aplica después. |
| 3 | **Base de datos de pruebas** | Hoy estos libretos crean datos `PRUEBA-` en TEST que **no se borran** (se dan de baja) y gastan numeración; no se pueden repetir limpios. Falta definir una **base de pruebas repetible** (con instantánea o copia para volver al punto de partida, sin datos reales, con un buzón de correo local en lugar de la cuenta de correo real). Con ella se podrán simular también las acciones que aquí quedan "solo con permiso del equipo" («Aplicar» de «Pasar rutas desde representantes», «Importar de verdad» el historial). |
| 4 | Decisión de Luis sobre **quitar al último cliente o cadena de una oferta «Incluir»** | Hoy no se puede (409). Cambió una decisión anterior y falta que Luis la revise (decisión 10 del Lote 247). Lo ves en 12.18. |

## Anexo G — Si algo no sale como dice el libreto

1. **No ves una pantalla o un botón:** casi siempre falta un permiso o un módulo. Revisa la tabla de usuarios (1.1) y, con el Administrador, Sistema → Roles y usuarios. Si lo ve el Administrador y no el usuario de la etiqueta, es un hallazgo de permisos: anótalo.
2. **No existe «Contra orden de compra» al crear un recibo:** falta `purchasing.receive` o el módulo Compras (el Operador de almacén no lo trae a propósito).
3. **No aparece Sistema → Plantillas:** falta el módulo Integraciones (solo lo enciende el administrador de la plataforma). Crea la plantilla desde el importador de Compras.
4. **El análisis sale en cero o aparece «Para que el análisis cuadre falta:»:** mira la «Fecha de corte» (Configuración → Ajustes o «Importar historial»), el «Mes» elegido (por omisión es el último mes **completo**, no el actual) y que haya facturas emitidas del mes.
5. **El kit no sale en el pedido o dice «Se pueden armar: 0»:** faltan piezas en existencia (revisa el libreto 3), o la oferta del kit no está vigente o está desactivada.
6. **«Exportar a QuickBooks» (ventas) no muestra nada:** una orden despachada no basta; primero hay que **facturarla y aprobar la corrida** (libreto 6).
7. **Una orden de compra no sale en «Pasar órdenes de compra a QuickBooks»:** está en Borrador o Cancelada, ya está «En QuickBooks», o **vino de QuickBooks** (esas nunca se exportan).
8. **No llega ningún correo:** en TEST se desvía a `teikem@cerevelo.com` (por diseño); mira la pestaña «Registro» de Reglas de aviso. Con la regla apagada no sale nada.
9. **No ves «Modificar orden» o «Por aprobar»:** faltan `sales.modify` o `sales.modify.approve`. Una orden en borrador, cancelada o ya facturada no se modifica (la facturada solo admite adición).
10. **Los números de documento saltan:** es normal; el contador se gasta en cada intento de otras personas y en cada ensayo.
11. **Un mensaje sale en español cuando el idioma es English** (o al revés): los mensajes del servidor vienen en español y la pantalla traduce los conocidos; anótalo como «texto» si el mensaje debería estar traducido.
12. **Un paso depende de datos que no tienes** (por ejemplo entrega configurada): márcalo «no probado» en el anexo C y sigue con el siguiente.

## Anexo H — Datos que hay que preparar antes de probar

Todo lo de este anexo (menos los archivos de H.4, que ya están en el repositorio) **lo deja listo el script** `scripts/pruebas/preparar-datos-libreto.sql` **antes** de la primera prueba, en TEST o en una copia de desarrollo (**nunca en producción**: el script se niega). Nada de lo que crea lleva datos reales. No se crea nada a mano: las tablas de abajo dicen cómo debe quedar, para comprobarlo.

### H.0 Cómo cargar estos datos con el script

Lo corre el dueño, en este orden:

1. **Restaurar la base de producción sobre la base de pruebas** (la local de desarrollo o la de TEST).
2. **Correr `db-update`** en esa base, para que quede en la versión del software que se va a probar.
3. **Correr el script** desde la raíz del repositorio (en desarrollo):

   ```
   sqlcmd -S "localhost,1433" -E -C -f 65001 -b -d Teikem -i scripts\pruebas\preparar-datos-libreto.sql
   ```

   (en otro servidor: su nombre en `-S`, el nombre de la base en `-d`, y `-U <usuario>` en vez de `-E` si no es autenticación de Windows; deja `-f 65001`: el script lleva acentos).
4. **Reiniciar el API** (o esperar 5 minutos): los permisos y los módulos se guardan un rato en memoria.

Qué hace el script (todo en una sola transacción; si algo falla, no deja nada a medias):

- **Corre en la base que se le indique** (no revisa el nombre). **Nunca se corre en producción**: los usuarios de prueba tienen contraseña conocida y cambia los correos de los clientes.
- Trabaja en la compañía **Advance Solutions** (la busca por nombre): enciende los módulos de H.2, crea los tres roles `PRUEBA`, los **nueve usuarios** de H.3 (con la contraseña genérica de la sección 1.1, que es solo de estos usuarios de prueba; el segundo paso se configura al entrar, ver 1.1), los **siete clientes** de H.1 y los **dos proveedores** de H.2. No crea productos (los crea el libreto 1) ni almacén (se usa el de Advance Solutions).
- **Cambia los correos de TODOS los clientes de la base** (de todas las compañías) a `teikem+cliente-<nombre>@cerevelo.com` (el nombre del cliente en minúsculas, sin acentos, con guiones; si un cliente tiene varios correos, `-2`, `-3`…): los correos del cliente y de sus contactos, los de sus direcciones (consignatarios), los «correos extra» de los avisos, y los usuarios del portal del cliente y de consignatarios. Así ningún correo de las pruebas le llega a un cliente real. **No toca** a los usuarios del personal ni las direcciones que ya son `@cerevelo.com`.
- **También crea** (si no existen): la **tasa de IVU** por omisión (Estatal 10.5 % + Municipal 1 % = 11.5 %) cuando la compañía no tiene ninguna; un contrato **`PRUEBA-TARIFA-<id>`** con tarifa fija de **$10.00 STANDARD/BOX** para los siete clientes `PRUEBA-*` (para poder empacar, libreto 14C); y deja **aceptados los términos** de los nueve usuarios de prueba, así que ya no hay que aceptarlos al entrar.
- **Se puede volver a correr** las veces que haga falta: no duplica nada, y cada vez **restablece la contraseña genérica, el rol y los permisos extra** de los nueve usuarios `teikem+prueba-…` (solo de esos), para que una prueba repetida arranque igual.
- Al terminar **imprime un informe**: usuarios (creados o ya existentes) con su rol y lo que les falta o les sobra frente a H.3, clientes, proveedores, módulos, cuántos correos cambió, y con qué empieza Advance Solutions (almacén y su modo de recepción, tasa de IVU por omisión y sus componentes, base de facturación, reglas de aviso de ventas activas). Lee las líneas que dicen **OJO**: son las diferencias con lo que este libreto supone.

### H.1 Clientes `PRUEBA-*`

**Ya vienen creados por el script** (H.0); se ven en **Listas → Clientes y contratos**. Cada uno tiene el **Nombre** exacto de la tabla, el **«Término de pago»** de **30 días** (así el asistente de ventas muestra «Forma de pago: Crédito» y «Término del crédito: 30 días», paso 4.4), un código corto `PRUEBA-…` y ningún contrato. No llevan direcciones ni teléfonos. Ninguno lleva cadena, ruta de venta, vendedor preferido ni exención al empezar (los libretos los asignan). Todos están **activos** (no son «prospectos» que haya que aprobar). Si falta alguno, no lo crees a mano: pide que se corra el script.

| Cliente | Se usa en | Cómo debe quedar |
|---|---|---|
| `PRUEBA-FARM 1` | Casi todos (cliente principal): 4 a 15 | Contacto `PRUEBA Contacto` con correo `teikem+cliente-prueba-farm-1@cerevelo.com`. (El libreto 8, paso 8.15, marca después «Recibe avisos por correo».) |
| `PRUEBA-FARM 2` | 9, 10, 12, 13 | Sin precios propios, sin exención. |
| `PRUEBA-FARM 3` | 10, 12 | Sin cadena. |
| `PRUEBA-FARMACIA 4` | 10 (no debe entrar con «Palabra completa»), 14G | Su nombre se parece a los anteriores a propósito. |
| `PRUEBA-OTRA 1` | 10, 12 | Sin cadena. |
| `PRUEBA-SIN CADENA 1` | 8 (V4), 12, 13, 14 | **Sin correo y sin contactos con correo.** |
| `PRUEBA-INT 1` | Solo el libreto 15 | Sin cadena, sin ruta, sin exención. |

Para que `historial-ventas-PRUEBA.csv` empareje clientes, los nombres `PRUEBA-FARM 1`, `PRUEBA-FARM 2` y `PRUEBA-OTRA 1` deben existir tal cual; el cliente `PRUEBA-HISTORICO SIN EMPAREJAR` **no** se crea (sale «sin emparejar» a propósito).

### H.2 Proveedores, almacén y configuración

| Dato | Cómo debe estar |
|---|---|
| Proveedores `PRUEBA-PROVEEDOR 1` y `PRUEBA-PROVEEDOR 2` | **Ya creados por el script**; se ven en **Almacén → Proveedores**, activos, con el nombre idéntico al de los archivos. |
| Almacén | **El de Advance Solutions** (no se crea ningún almacén de prueba). El libreto supone que es el único de la compañía. Está en «Con acomodo» y su zona de recepción no tiene posiciones: en cada recibo se elige «Modo de recepción» = «Directo a posición» (no se toca el almacén). El script solo informa cómo está (código, modo de recepción, posiciones). |
| Impuestos | Contabilidad → Impuestos → «Tasas»: tasa por omisión con estatal 10.5 % y municipal 1 %. El script no la cambia: informa la que hay. |
| Facturación | Contabilidad → Facturación → «Ajustes»: «Al despachar (recoger)». El script no lo cambia: informa lo que hay. |
| Módulos | `SALES_ORDERS`, `PURCHASING`, `BILLING`, `TAX`, `CATALOG`, `WMS_LOTSERIAL` y, para Sistema → Plantillas, `INTEGRATIONS`. **Los enciende el script.** |
| Reglas de aviso | Ninguna regla de correo activa de ventas al empezar (libreto 8). «Avisar al cliente» de vencimientos, apagado. El script no las cambia: avisa si hay alguna encendida (paso P.6). |
| Categoría de producto | Una cualquiera (por ejemplo BOXES). |

### H.3 Usuarios y roles (con permisos)

**Ya están creados por el script** (H.0); se ven en **Sistema → Roles y usuarios**. **Son los únicos usuarios con los que se hacen estas pruebas: no se crean a mano ni se usan usuarios reales.** **Roles:** se usan los de la compañía (Administrador de la compañía, Supervisor de ventas, Ventas, Oficina de ventas, Operador de almacén; su nombre interno es `TenantAdmin`, `SalesSupervisor`, `Sales`, `SalesOffice` y `WarehouseOperator`; si alguno no existía en Advance Solutions, el script lo copia de la plantilla del sistema) y los tres de prueba (**PRUEBA Consulta**, **PRUEBA Editor de clientes**, **PRUEBA Solo avisos**), que crea el script con los permisos exactos de la tabla. **Usuarios:** los nueve tienen nombre «PRUEBA …», entran con el correo de la tabla y con la contraseña genérica de la sección 1.1 (solo de estos usuarios de prueba, solo en bases de prueba), configuran el segundo paso (MFA) la primera vez que entran en TEST o staging, y pertenecen solo a Advance Solutions. La columna «Permisos extra» dice los permisos sueltos que el script le pone a cada uno además de su rol (los que la tabla pide y el rol no trae). Cada persona de ventas que sea titular o apoyo de una ruta debe ser un usuario activo de la compañía (el representante siempre lleva usuario): Ventas 1 y Ventas 2 lo son.

| Usuario | Entra con el correo | Rol | Permisos extra | Permisos que se usan (códigos exactos) | Lo que NO debe tener |
|---|---|---|---|---|---|
| Administrador | `teikem+prueba-admin@cerevelo.com` | Administrador de la compañía | — | Todos | — |
| Supervisor de ventas | `teikem+prueba-supervisor@cerevelo.com` | Supervisor de ventas | `sales.create` | `sales.view`, `sales.create`, `sales.pricelist`, `sales.chain`, `sales.analysis.view`, `sales.analysis.manage`, `sales.modify`, `sales.tax`, `sales.modify.approve`, `clients.read` | — |
| Ventas 1 | `teikem+prueba-ventas1@cerevelo.com` | Ventas | `sales.price` | `sales.view`, `sales.create`, `clients.read`, `sales.price` | `sales.modify` |
| Ventas 2 | `teikem+prueba-ventas2@cerevelo.com` | Ventas | — | `sales.view`, `sales.create`, `clients.read` | `sales.price`, `sales.chain` |
| Oficina | `teikem+prueba-oficina@cerevelo.com` | Oficina de ventas | `clients.read` | `sales.view`, `sales.modify`, `sales.analysis.view`, `sales.quickbooks.view`, `sales.quickbooks.export`, `sales.quickbooks.mark`, `clients.read` | `sales.tax`, `sales.modify.approve`, `warehouse.reopen-pack`, `billing.approve` |
| Almacén | `teikem+prueba-almacen@cerevelo.com` | Operador de almacén | — | `inventory.view`, `products.view`, `receipts.view`, `pickbatches.view`, `kardex.view`, `warehouse.receive`, `warehouse.pick`, `warehouse.issue`, `sales.view` | `purchasing.receive`, `orders.create`, `warehouse.reopen-pack` |
| Consulta | `teikem+prueba-consulta@cerevelo.com` | PRUEBA Consulta | — | `products.view`, `inventory.view`, `receipts.view`, `pickbatches.view`, `kardex.view`, `sales.view`, `clients.read`, `purchasing.view`, `billing.view`, `sales.analysis.view` | Cualquier permiso de escribir |
| Editor de clientes | `teikem+prueba-editor-clientes@cerevelo.com` | PRUEBA Editor de clientes | — | `clients.read`, `clients.update`, `sales.view` | `tax.manage` |
| Solo avisos (opcional) | `teikem+prueba-solo-avisos@cerevelo.com` | PRUEBA Solo avisos | — | `notifications.manage` | `sales.view` |

### H.4 Archivos de prueba (carpeta `docs/pruebas/datos-libreto/`)

Los archivos ya están creados y **se validaron contra los importadores reales** del sistema (el 2026-11-30, con una prueba automática temporal sobre la base en memoria: sin correo, sin red, sin tocar TEST ni producción; la prueba no se dejó en el repositorio). Esto prueba el **formato**; no prueba la pantalla ni QuickBooks.

| Archivo | Para qué | Contenido exacto | Validado |
|---|---|---|---|
| `compras-quickbooks-PRUEBA.csv` | Libreto 2 (importador «QuickBooks» de Compras) | Formato del reporte de compras de QuickBooks Desktop: cabecera `,"Type","Date","Num","Source Name","Memo","Adj","P. O. #","Name",…,"Item","Item Description",…,"Qty","Cost Price","Debit","Credit","Amount","Balance"`; un renglón de encabezado y uno «Total …» por proveedor; 5 renglones `Bill` de fecha 11/30/2026: OC-001 (`PRUEBA-A` 100 × 2.00, `PRUEBA-B` 50 × 3.00), OC-003 (`PRUEBA-NOEXISTE` 5 × 1.00) y OC-002 (`PRUEBA-C` 200 × 1.00, `PRUEBA-NUEVO` 40 × 0.50). El ítem va como `SKU (Descripción)`. | **Sí**: «Revisar» da 3 órdenes: 2 listas (350.00 y 220.00), 1 bloqueada con «Falta el producto PRUEBA-NOEXISTE…»; importar crea 2; repetir da 2 «ya importadas». Requiere los productos `PRUEBA-A`, `B`, `C` y `NUEVO` y los dos proveedores. |
| `compras-plantilla-PRUEBA.csv` | Libreto 11 (origen «Plantilla») | `;` como separador, sin encabezado, 7 filas: documento; SKU; cantidad; costo; fecha (`AAAA-MM-DD`; `abc` en PL-004). Documentos PL-001 a PL-005 como describe el libreto 11. | **Sí**, con la plantilla del paso 11.9: 5 órdenes: 2 listas (70.00 y 8.00) y 3 bloqueadas con los tres mensajes de 11.12 (el de los costos dice «(1, 1.5)»). |
| `compras-integracion-PRUEBA.csv` | Libreto 15 (misma plantilla) | Una fila: `PRUEBA-INT-OC-1;PRUEBA-INT-1;100;2.00;2026-11-30`. | **Sí**: 1 orden lista, total 200.00. Requiere el producto `PRUEBA-INT-1` y `PRUEBA-PROVEEDOR 1`. |
| `historial-ventas-PRUEBA.csv` | Libreto 7 («Importar historial» → «Simular») | Formato «Sales by Item Detail» de QuickBooks: cabecera `,"Type","Date","Num","Memo","Name","Qty","Sales Price","Amount","Balance"`; sección Inventory con 4 ítems (`PRUEBA-A`, `PRUEBA-B`, `PRUEBA-C`, `PRUEBA-HIST-X`), una nota de crédito, sección Discounts con un descuento del 2 % y renglón `TOTAL` de 281.00. | **Sí**: 7 líneas, suma 281.00 = TOTAL del reporte («cuadra»), 2026-09: 140.00 y 2026-10: 141.00, 1 cliente y 1 ítem sin emparejar a propósito. |
| `foto-PRUEBA.png` | Libreto 1 y 15 (foto de producto) | PNG de 480 × 360 con una caja y la palabra PRUEBA. | Se ve bien; la pantalla la reduce a 1200 px como máximo. |
| `cert-estatal-PRUEBA.pdf`, `cert-municipal-PRUEBA.pdf`, `cert-total-PRUEBA.pdf` | Libreto 13 y 15 (documentos del cliente) | PDF de una página que dice «PRUEBA» y el tipo de certificado; no es un certificado real. | Formato PDF válido (1 página). No se subieron a la pantalla. |
| `autorizacion-cliente-PRUEBA.png` | Libreto 14 y 15 (evidencia de la autorización) | PNG de 900 × 520: captura inventada de un correo («PRUEBA Cliente» autoriza subir `PRUEBA-C` a 12 unidades). | Se ve bien. No se subió a la pantalla. |

**Lo que no se pudo verificar:** que la pantalla (navegador) acepte estos archivos con «Elegir archivo» (se validaron contra los servicios del servidor, no contra la interfaz); que TEST tenga los mismos módulos y datos; y cualquier importación en QuickBooks Desktop real (anexo F).
