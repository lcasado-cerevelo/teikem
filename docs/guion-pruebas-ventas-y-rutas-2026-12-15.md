# Libreto de pruebas de Ventas y rutas (tandas 1 a 3, los 15 requerimientos; actualizado 2026-12-17)

**Todo se prueba en el ambiente de pruebas (TEST), nunca en producción.** Está escrito para que lo pueda seguir alguien que nunca ha tocado el sistema:
cada caso dice **dónde tocar** y **qué debe ver** en la pantalla. Los textos entre « » son los que aparecen escritos en la pantalla; los mensajes de error van **exactos**, con su código HTTP cuando lo tienen.
Los nombres de menús y botones van **en inglés, tal como salen en su interfaz**, y la primera vez que aparecen en cada caso llevan el español entre paréntesis y en cursiva, por ejemplo **Sales** (*Ventas*).
Los datos son de prueba (prefijo `PRUEBA-`, ver sección 1.4). Lo que no se pudo comprobar leyendo el manual y el código está en la sección 7; los pasos **no se han ensayado en un aparato real**, así que conviene hacer una pasada rápida antes de la corrida oficial.

Lo prueban Luis, los supervisores y los vendedores, **a modo de prueba**, y cubre todo lo construido en las tandas 1, 2 y 3 de «Ventas y rutas». Parte de la reunión de vendedores del 2026-12-15 y del plan [ventas-y-rutas-plan-2026-12-15.md](ventas-y-rutas-plan-2026-12-15.md), sección «Guión de pruebas».

La fuente de cada resultado esperado son los capítulos del manual ya escritos: [48 Pedido guiado](manual/48-pedido-guiado.md), [18 Órdenes de venta](manual/18-ordenes-de-venta.md), [55 Precios especiales y ofertas](manual/55-precios-especiales-y-ofertas.md), [68 Ruta del vendedor](manual/68-ruta-del-vendedor.md), [70 Autorización de ventas](manual/70-autorizacion-de-ventas-a-clientes-con-vencido.md), [77 PDF de la orden de venta](manual/77-pdf-de-la-orden-de-venta.md), [78 Informe diario de visitas](manual/78-informe-diario-de-visitas.md), [06 Inventario y almacén](manual/06-inventario-y-almacen.md), [01 Plataforma y seguridad](manual/01-plataforma-y-seguridad.md) (fechas) y la [FAQ](manual/faq.md). Si algo de este libreto no coincide con lo que se ve en pantalla, **eso es un hallazgo**: anótelo con la plantilla de la sección 6.3.


## Cómo está organizado

| Sección | Qué trae |
|---|---|
| 0. Palabras que se usan | Qué significa cada palabra del libreto y los nombres de menús y botones en inglés (web y celular) |
| 1. Antes de empezar | Advertencias, ambiente, cuentas por rol, datos de ejemplo, APK, qué se prueba en web y qué en celular |
| 2. Casos por requerimiento | Un bloque por requerimiento (T1 a T15) y dos de la tanda 2 (T16 y T17); cada caso dice quién, dónde, una tabla de pasos («qué hace usted» y «qué debe ver») y «Mire también» (efectos en otros módulos) |
| 3. Casos de punta a punta | Un día completo de ventas, de la calle a la factura y al Análisis de ventas (E2E-01 a E2E-06) |
| 4. Permisos, idiomas, tema, 360 px y fechas | Matriz por rol (M-01 a M-08) y checklist por pantalla nueva (C-01 a C-06) |
| 5. Casos negativos y de borde | N-01 en adelante |
| 6. Hoja de resultados y plantilla de hallazgos | Tabla para copiar a una hoja de cálculo |
| 7. Dudas / no verificado | Lo que el manual no deja claro o no se pudo comprobar |

**Cómo leer un caso.** El número `T7-03` es el requerimiento 7, caso 3. En la columna **Qué debe ver** el mensaje va **exacto** (con su código HTTP cuando lo tiene), copiado del manual o de los textos de la interfaz. **Mire también** son las cosas que hay que mirar **en otros módulos** aunque el caso no los toque: inventario, recolección, facturación, análisis, avisos. Un caso está OK solo si lo esperado **y** lo de «Mire también» se cumplen.

> LUIS: donde hay algo que usted debe decidir, preparar o autorizar, el caso trae una nota como esta, que empieza con «LUIS:».

---


## 0. Palabras que se usan

| Palabra | Qué es |
|---|---|
| **Caso** | Un recorrido corto con su número: `T7-03` (requerimiento 7, caso 3), `E2E-01` (un día completo, de punta a punta), `M-01` (permisos por rol), `C-01` (idioma, tema, 360 px y fechas de una pantalla) y `N-01` (caso negativo o de borde). |
| **Tanda / requerimiento** | Cada entrega de «Ventas y rutas» (tandas 1, 2 y 3) y cada uno de los 15 pedidos de la reunión de vendedores del 2026-12-15. |
| **TEST** | El ambiente de pruebas. Nada de este libreto se hace en producción. |
| **V1, V1b, V2, S1, O1, A1, ADM** | Las cuentas de prueba por rol (vendedor, otro vendedor, vendedor que puede cambiar el término, supervisor, oficina de ventas, almacén y administrador). Están en la sección 1.3. |
| **CLI-A, CLI-B, CLI-C, PROD-A1…** | Los clientes y productos de prueba. Están en la sección 1.4 y llevan el prefijo `PRUEBA-`. |
| **Qué debe ver** | Lo que tiene que aparecer en la pantalla después de hacer el paso. Si no aparece, es un hallazgo. |
| **Mire también** | Lo que hay que comprobar fuera de la pantalla del caso (inventario, recolección, facturación, análisis, avisos). |
| **Hallazgo** | Algo que no coincide con lo que dice el libreto o el manual. Se anota con la plantilla de la sección 6.3. |
| **Celular / web** | «Celular» es la app del vendedor; «web» es la pantalla del navegador en la computadora. |
| **Borrador, Solicitada, Sometido** | Estados que se ven en pantalla: el pedido o el informe todavía se puede cambiar (Borrador), el pedido ya se envió y reservó inventario (Solicitada) o el informe del día ya se mandó al supervisor y quedó de solo lectura (Sometido). |
| **Disponible y Reservado** | Dos columnas de Products & inventory (*Productos e inventario*): lo que se puede vender y lo que ya está apartado por pedidos. |
| **Por confirmar** | La parte de un pedido que se envía pero todavía no se confirma; no se reserva ni se cobra hasta que se confirme o se descarte. |
| **Adición** | Orden nueva que nace al confirmar lo que quedaba por confirmar de una orden de la que ya se recolectó algo. |
| **Paquete** | Empaque con varias unidades (por ejemplo, de 6). Un producto «Se vende solo por paquete» se pide de 6 en 6. |
| **Jornada** | El recorrido del día del vendedor en la calle, con rastreo por GPS. |
| **Visita sin rastreo** | Visita registrada sin encender el GPS, con **Record visit (no GPS)** (*Registrar visita (sin GPS)*). |
| **Someter** | Mandar el informe del día al supervisor. Después queda de solo lectura hasta que el supervisor lo reabra. |
| **APK** | El archivo que se instala en el celular Android para probar la app del vendedor. Está en la sección 1.5. |
| **Campana** | El icono de avisos del sistema (arriba en la pantalla). |

### Nombres de menús y botones: español e inglés

Estos son los nombres que usa este libreto. En la web (menú lateral y pantallas):

| Español | English (como sale en pantalla) |
|---|---|
| Ventas (menú) / Órdenes de venta (pantalla) | Sales / Sales orders |
| Nueva orden | New order |
| Pendientes de autorización | Pending authorization |
| Análisis de ventas | Sales analysis |
| Informes de visitas | Visit reports |
| Frecuencia de compra | Purchase frequency |
| Ruta del vendedor | Seller route |
| Productos e inventario | Products & inventory |
| Recolección y empaque | Picking & packing |
| Facturación | Billing |
| Procesar entregas | Process deliveries |
| Precios y ofertas | Prices and offers |
| Clientes y contratos | Clients & contracts |
| Roles y usuarios | Roles & users |
| Reglas de aviso | Notification rules |
| Precios especiales | Special prices |
| Permitir ajuste del vendedor | Allow seller adjustment |
| Precio mínimo | Minimum price |
| Se vende solo por paquete | Sold by pack only |
| Medio del pedido | Order medium |
| Confirmar parcial | Partial confirmation |
| Por confirmar / Con líneas por confirmar | Pending confirmation / With lines pending confirmation |
| Siguiente, Atrás, Enviar pedido | Next, Back, Send order |
| Autorizar, Rechazar | Authorize, Reject |
| Reabrir, Descargar PDF, Exportar a Excel | Reopen, Download PDF, Export to Excel |
| Ya le toca, Sin datos suficientes, Ventana | Due, Not enough data, Window |
| Vendedor (filtro) | Seller |

En el celular (app del vendedor):

| Español | English (como sale en pantalla) |
|---|---|
| Pedidos / Nuevo pedido / Mis pedidos | Orders / New order / My orders |
| Todos / Todos los productos | All / All products |
| Ruta de visitas | Visit route |
| Iniciar jornada, Terminar jornada | Start workday, End workday |
| Persígueme, Solo llegadas | Follow me, Arrivals only |
| Llegué a un cliente | I arrived at a customer |
| Registrar visita (sin GPS) | Record visit (no GPS) |
| Marcar salida | Mark departure |
| Corregir horas, Guardar horas | Fix times, Save times |
| Informe de visitas (menú), Informe del día | Visit report, Daily report |
| Agregar visita | Add visit |
| Someter informe del día | Submit daily report |
| Ver PDF, Compartir PDF | View PDF, Share PDF |
| Editar, Cambiar, Borrar | Edit, Change, Delete |
| Quitar, Volver a pedir | Remove, Order again |
| Confirmar parcial, Confirmar todo el pedido | Partial confirmation, Confirm the whole order |
| Confirmar, Descartar | Confirm, Discard |
| Medio del pedido | Order medium |

---


## 1. Antes de empezar

### 1.1 Advertencias (leer antes de empezar)

1. **Se prueba en el ambiente de pruebas (TEST), nunca en producción.** Nada de este libreto se corre contra los datos reales de ningún cliente. Los clientes, productos y pedidos de prueba llevan el prefijo `PRUEBA-` para reconocerlos y limpiarlos después.
2. **Correo.** Los avisos de este libreto (informe sometido, término de pago por aprobar, etc.) salen **por la campana**; las reglas de correo solo se prueban si el dueño lo pide. **Nadie usa Brevo para «comprobar» nada**: hay una cuota diaria de 300 correos que ya se agotó una vez. En TEST, **todo correo a direcciones que no sean `@cerevelo.com` se desvía a `teikem@cerevelo.com`**: eso es por diseño, no un error. No pongan correos de clientes reales en los clientes de prueba.
3. **Compartir el PDF (T13) con el teléfono**: mándelo a su propio WhatsApp, a Drive o a «Guardar», **no a un cliente real**.
4. **No se recrea ni se restaura la base** para probar. Si un dato de prueba queda mal, se corrige o se cancela; no se borra nada «a mano» en la base.
5. **Una persona a la vez por cuenta de prueba**: dos sesiones con la misma cuenta mezclan los resultados (por ejemplo, el informe del día).
6. Tome captura de cada FALLA (sin datos reales a la vista) y anótela con la plantilla de la sección 6.3.

> LUIS: usted es la única persona que usa Brevo. Ningún caso de este libreto le pide mandar un correo real; si quiere probar las reglas de correo, dígalo y se prepara aparte.

### 1.2 Ambiente

- Web de pruebas: la dirección del ambiente TEST que indique el dueño (la app de TEST apunta de fábrica a `https://test.advancelogisticspr.com`). Todas las cuentas de abajo se crean **ahí**.
- Hora y día: el informe diario y la frecuencia de compra dependen del día de la compañía; anote el día en que prueba.
- Para los casos con dos personas a la vez (por ejemplo T10-09) conviene tener la web abierta en la computadora y la app en el celular.

### 1.3 Cuentas de prueba por rol

Las crea el administrador en **Roles y usuarios** (Roles & users). Las claves las maneja cada quien; **no se escriben en este documento ni en las hojas de resultados**. Los permisos salen de las plantillas de rol del sistema (dato verificado en `PermissionCatalog`); el administrador debe **comprobar los permisos de cada cuenta** antes de empezar.

| Cuenta | Rol (plantilla) | Permisos que importan para este libreto | Se usa para |
|---|---|---|---|
| **V1** vendedor (sin `sales.viewall`) | Ventas (`Sales`) | `sales.view`, `sales.create`, `sales.cancel`, `sales.fieldtrack`, `sales.offline`; **sin** `sales.viewall`, `sales.price`, `sales.modify`, `sales.payment.loosen`, `sales.payment.approve`, `sales.analysis.view`, `sales.visitreport.review` | Casi todo lo del celular y la web del vendedor |
| **V1b** otro vendedor | Ventas (`Sales`) | Igual que V1 | Probar que un vendedor no ve ni toca lo de otro (T16, T10, N-xx) |
| **V2** vendedor que puede cambiar el término | Un rol propio copiado de «Ventas» al que el administrador agrega **«Cambiar términos de pago»** (`sales.payment.loosen`), **sin** «Aprobar cambios de término de pago» | `sales.payment.loosen` sin `sales.payment.approve` | T2 (término de pago pendiente) |
| **S1** supervisor de ventas | Supervisor de ventas (`SalesSupervisor`) | `sales.payment.approve`, `sales.payment.loosen`, `sales.visitreport.review`, `sales.viewall`, `sales.pricelist`, `sales.modify`, `sales.analysis.view` y `.manage`, `sales.fieldtrack`, `sales.create`, `sales.offline` | Aprobar, revisar informes, precios especiales, Análisis de ventas |
| **O1** oficina de ventas | Oficina de ventas (`SalesOffice`) | `sales.payment.approve`, `sales.visitreport.review`, `sales.viewall`, `sales.modify`, `sales.analysis.view`, `sales.create` | Ver todo, aprobar término, modificar órdenes |
| **A1** almacén | Operador de almacén (`WarehouseOperator`) | `sales.view`, `sales.viewall`, `sales.backorder`, recolección y empaque | Recolectar y despachar solo lo confirmado |
| **ADM** administrador | Admin de compañía (`TenantAdmin`) | Todos | Preparar datos, configurar, casos con `sales.price` |

Cada cuenta debe tener el módulo **Órdenes de venta** (`SALES_ORDERS`) encendido para la compañía de prueba. El supervisor **entra a Análisis de ventas** con `sales.analysis.view`; sin `sales.visitreport.review` la pestaña Informes de visitas no sale.

> LUIS: las claves de estas cuentas las maneja cada persona; no se escriben aquí ni en las hojas de resultados.

### 1.4 Datos de ejemplo (los prepara ADM antes de empezar)

No hay un script de carga para este libreto: los datos se crean desde las pantallas (véase la sección 7). Prefijo `PRUEBA-` en todo.

| Dato | Cómo debe quedar | Lo usan |
|---|---|---|
| **2 marcas**: `PRUEBA-MARCA-A` y `PRUEBA-MARCA-B` | Cada una con 4 o 5 productos activos con precio de lista y existencia suficiente (por ejemplo 100 unidades por producto) en el almacén de la compañía | T4, T8, T9 |
| **PROD-A1** (marca A) | Precio de lista 10.00; con **foto**; existencia 100 | T3, T7, T9, T10, T13 |
| **PROD-A2** (marca A) | **No photo** (*Sin foto*); precio de lista 5.00 | T3 |
| **PROD-PAQ6** (marca B) | Con **empaque de 6 unidades** y, en el bloque **Prices** (*Precios*), la casilla **«Sold by pack only»** (*Se vende solo por paquete*) marcada con **Units per sale pack** (*Unidades del paquete de venta*) = 6; existencia 60 | T6 |
| **PROD-EMP6** (marca B) | Con empaque de 6 pero **sin** la casilla; existencia 60 | T6-07 |
| **KIT-OFERTA** y una **oferta publicada y vigente** | Un kit de oferta o una oferta de un producto, con foto, vigente hoy y para el cliente de prueba; **más un producto en oferta** | T3, T8 |
| **CLI-A** (cliente de prueba A) | Precio especial en PROD-A1 de **10.00** con **«Allow seller adjustment»** (*Permitir ajuste del vendedor*) y **Precio mínimo 8.00**; término de pago **Crédito 30 días**; ruta de venta y representante de V1; dirección con pueblo; sin facturas vencidas | T7, T2, T9, T13, T14 |
| **CLI-B** (cliente de prueba B) | Precio especial en PROD-A2 con ajuste permitido y **mínimo distinto** (por ejemplo precio 5.00, mínimo 4.00); forma de pago contra entrega (COD); dirección en otro pueblo; ruta de V1 | T7, T10, T12 |
| **CLI-C** (cliente de prueba C) | Sin precios especiales; de una **cadena** que tenga un precio de cadena en PROD-A2; con **historial de compras** (3 o más compras en días distintos de los últimos 6 meses: importadas o ya pedidas) | T8, T14 |
| **Un término de pago distinto del de CLI-A** | Por ejemplo **Crédito 60 días** disponible en el catálogo | T2 |
| **Roles y cuentas** | Las de 1.3 | Todo |
| **Catálogos del informe** | Categorías de inventario (Monitores, Tirillas, Lancetas, Lanzadores) y marcas de la competencia: ya vienen de fábrica en cada compañía | T1 |
| **Un contacto** en CLI-A | Para escogerlo en «¿Con quién hablé?» | T1 |
| **Logo** de la compañía en Settings (*Ajustes*) → Brand (*Marca*) (versión para fondo claro, PNG, JPG o WebP) | Para el PDF | T13 |

Antes de empezar, ADM anota la **existencia (Disponible y Reservado)** de PROD-A1, PROD-A2 y PROD-PAQ6 en **Productos e inventario** (Products & inventory): sirve de punto de partida para verificar las reservas.

> LUIS: no hay un script que cargue estos datos; se crean a mano desde las pantallas (ver sección 7, duda 5).

### 1.5 El APK del celular

- **El APK que ya está instalado no sirve para este libreto.** No trae el PDF de la orden ni «Compartir PDF» (le faltan los módulos de archivos y compartir), ni las pantallas nuevas de las tandas 2 y 3 (Mis pedidos con Editar/Cambiar/Borrar, Confirmar parcial, Informe del día, Corregir horas). Hace falta **construir uno nuevo**.
- Se construye con `scripts\construir-apk.ps1 -App movil -Test` (la app del vendedor, ambiente TEST; el script pide la contraseña de la llave de firma, que la maneja Luis). `scripts\construir-apks-test.ps1` construye los tres APK de TEST de una vez. El APK sale en `F:\Download\TeikemApp` con el nombre `TeikemTest-<versión>-c<código>.apk`.
- Se instala **encima** del anterior sin desinstalar (conserva la configuración del teléfono). Verifique al abrir que la app dice **TEST** y que apunta al servidor de pruebas.
- Para los casos sin conexión, antes de salir de la señal hay que tocar **«Actualizar datos»** (descarga de la cartera, precios y mínimos).

> LUIS: el script de construcción pide la contraseña de la llave de firma, que maneja usted.

### 1.6 Qué se prueba en la web y qué en el celular

| Qué | Dónde |
|---|---|
| Pedido guiado en la computadora (Todos, paquete, precio ajustado, Confirmar parcial, medio del pedido, término de pago) | **Web**: Sales (*Ventas*) › Sales orders (*Órdenes de venta*) › New order (*Nueva orden*) |
| Pedido en el teléfono (fotos, Todos, tipo de precio, paquete, mínimo, Confirmar parcial, medio) | **Celular**: Orders (*Pedidos*) › New order (*Nuevo pedido*) |
| Mis pedidos: Editar, Cambiar, Borrar, Ver PDF, Compartir PDF, Por confirmar | **Celular**: Orders (*Pedidos*) › My orders (*Mis pedidos*) |
| Ruta de visitas, Registrar visita (sin GPS), Corregir horas, Informe del día | **Celular** (con GPS real para los casos con rastreo; el sin GPS se puede probar en cualquier lugar) |
| Informes de visitas (lista, detalle, PDF, Excel, Reabrir) | **Web**: Sales analysis (*Análisis de ventas*) › Visit reports (*Informes de visitas*) |
| Ruta del vendedor (duración, con venta y sin venta, jornada «Sin rastreo») | **Web**: Sales analysis (*Análisis de ventas*) › Seller route (*Ruta del vendedor*) |
| Frecuencia de compra | **Web**: Sales analysis (*Análisis de ventas*) › Purchase frequency (*Frecuencia de compra*), y la ficha del cliente; **celular**: formulario de la visita |
| Pendientes de autorización (aprobar o rechazar término de pago) | **Web**: Sales (*Ventas*) › Pending authorization (*Pendientes de autorización*) |
| Precios especiales con mínimo | **Web**: Clients & contracts (*Clientes y contratos*) › ficha del cliente › Special prices (*Precios especiales*) |
| Producto «Se vende solo por paquete» | **Web**: Products & inventory (*Productos e inventario*) › Edit product (*Editar producto*) |
| Inventario, recolección, facturación | **Web**: Products & inventory (*Productos e inventario*), Picking & packing (*Recolección y empaque*), Billing (*Facturación*), Process deliveries (*Procesar entregas*) |

---

## 2. Casos por requerimiento

> Convenciones: «Mire también» lista lo que hay que comprobar **fuera** de la pantalla del caso. Si no aplica, se omite. Las existencias se miran en **Productos e inventario** (columnas Disponible y Reservado).

### T1 — Informe diario de visitas (requerimiento 1)

**Manual:** [78](manual/78-informe-diario-de-visitas.md). **Preparación:** V1 con una jornada del día, al menos 3 visitas hoy (una con pedido ligado, una sin pedido, una sin formulario) y S1 con la pestaña Informes de visitas.

#### T1-01 — El informe del día llega lleno

**Quién:** V1 (`sales.fieldtrack`) · **Dónde:** celular, Start (*Inicio*) › Visit report (*Informe de visitas*) (o Visit route (*Ruta de visitas*) › Daily report (*Informe del día*))

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Abra el informe del día de hoy | — |
| 2 | Mire el encabezado, los conteos y la lista **Visits of the day** (*Visitas del día*) | — |
| Al final | Compare con lo esperado | • «Report day» (*Día del informe*) = hoy<br>• estado **Draft** (*Borrador*) y la ruta<br>• conteos Visitas, Pendientes, Pedidos, Ventas (y debajo Completas, Cobros, Cierres telefónicos, Propuestas, Seguimientos, Pueblos). Cada visita trae número, cliente, pueblo, llegada–salida, duración con su origen, el pedido ligado («Pedido OV-… · $») y el distintivo **Complete** (*Completa*) o **Pending** (*Pendiente*) con «Falta: …». |

**Mire también (otros módulos):** Los pedidos del día coinciden con **My orders** (*Mis pedidos*); los pueblos salen de la dirección de cada cliente.

#### T1-02 — Contestar una visita tocando, sin escribir

**Quién:** V1 · **Dónde:** celular, Daily report (*Informe del día*) › tocar una visita sin pedido

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | En **¿Qué se hizo?** toque «Presenté la oferta» y «Seguimiento» | — |
| 2 | En **¿Con quién hablé?** toque «Compradora» y escoja el contacto de CLI-A | — |
| 3 | En **Si no hubo orden, ¿por qué?** toque «Evalúa la oferta» | — |
| 4 | En **Follow-up date** (*Fecha de seguimiento*) (aparece solo con «Seguimiento») escoja una fecha con el calendario | — |
| 5 | En **Inventory the pharmacy has** (*Inventario que tiene la farmacia*) suba Monitores y Tirillas con **+** | — |
| 6 | En **Competition** (*Competencia*) toque una marca **At the pharmacy counter** (*En recetario*) y otra **On the floor** (*En piso*), y **+ Other** (*+ Otra*) con una marca escrita | — |
| 7 | Escriba una **Short note** (*Nota breve*) | — |
| Al final | Compare con lo esperado | • el indicador pasa de «Saves by itself as you tap» (*Se guarda solo al tocar*) a «Guardando…» y «Saved» (*Guardado*) unos 0.8 segundos después del último toque<br>• al final dice **Visit complete** (*Visita completa*). «+ Other» deja la marca como chip con ✕ para quitarla. |

**Mire también (otros módulos):** Al salir y volver a entrar, todo sigue marcado (se guardó como borrador).

#### T1-03 — «Igual que la última vez»

**Quién:** V1 · **Dónde:** celular, formulario de una **segunda** visita al mismo cliente (otro día, o la misma visita de otro día)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Abra el formulario de una visita nueva a CLI-A cuya visita anterior ya se contestó | llegan llenos con quién habló, el inventario y la competencia de la visita anterior, con el aviso «Con quién hablaste, el inventario y la competencia vienen igual que la última vez ({fecha}). Cambia solo lo que sea distinto.» |

**Mire también (otros módulos):** Cambie solo el inventario y comprobar que lo demás se conserva.

#### T1-04 — Visita con pedido: «Tomé orden» solo y sin razón de no orden

**Quién:** V1 · **Dónde:** celular, visita con pedido ligado

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Abra el formulario de la visita que tiene pedido | sale «Pedido de esta visita: OV-… · $…», «Tomé orden» ya marcada y, en lugar de la pregunta por qué no hubo orden, el texto «La visita tiene pedido: no hace falta la razón de no orden.» |

**Mire también (otros módulos):** En la web (T1-09) esa visita **no** cuenta en las barreras.

#### T1-05 — Cobro recogido

**Quién:** V1 · **Dónde:** celular, formulario de una visita

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Toque «Recogí cheque/cobro»: aparece **Amount collected** (*Monto cobrado*) | — |
| 2 | Escriba `abc` | — |
| 3 | Escriba `250.00` | — |
| 4 | Desmarque «Recogí cheque/cobro» | — |
| Al final | Compare con lo esperado | con `abc` sale «Escribe el monto con números, por ejemplo 250.00 (menos de 1,000,000).»; con `250.00` se guarda; al desmarcar el campo desaparece. |

**Mire también (otros módulos):** El informe del día muestra «Cobros: 1 ($250.00)» mientras esté marcado (T1-09, tarjeta de cobros).

#### T1-06 — Visitas pendientes impiden someter

**Quién:** V1 · **Dónde:** celular, Daily report (*Informe del día*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Con al menos una visita sin formulario (distintivo **Pending** (*Pendiente*), «Falta: …»), mire el texto bajo el botón | — |
| 2 | Toque **Submit daily report** (*Someter informe del día*) | — |
| 3 | En la hoja, toque **Go to the first one** (*Ir a la primera*) | — |
| Al final | Compare con lo esperado | • bajo el botón «Faltan visitas por completar: N. Complétalas antes de someter.»<br>• la hoja dice «Visits still to complete» (*Quedan visitas por completar*) con las visitas y lo que les falta<br>• **Go to the first one** abre su formulario. Una visita está pendiente mientras no tenga qué se hizo, con quién habló o, sin orden, por qué. |

**Mire también (otros módulos):** El informe sigue en **Draft** (*Borrador*) y S1 no recibe aviso.

#### T1-07 — Someter el día

**Quién:** V1; luego S1 · **Dónde:** celular; luego campana de la web

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Complete todas las visitas | — |
| 2 | Escriba **Route or towns covered** (*Ruta o pueblos recorridos*) y **Actions for tomorrow** (*Acciones para mañana*) | — |
| 3 | Pulse **Submit daily report** (*Someter informe del día*) › «¿Someter el informe del día?» › **Yes, submit** (*Sí, someter*) | — |
| 4 | S1 abre la campana de avisos | — |
| Al final | Compare con lo esperado | • «Informe sometido. Se le avisó a tu supervisor.»<br>• estado **Submitted** (*Sometido*), solo lectura: arriba «Report submitted» (*Informe sometido*) con la hora, sin botón Someter, en cada visita el candado «Informe sometido: solo lectura» y los chips apagados. S1 recibe el aviso «… sometió su informe de visitas del …». |

**Mire también (otros módulos):** V1 **no** recibe aviso de su propio informe; quien tenga `sales.visitreport.review` (S1, O1, ADM) sí. Las visitas nuevas de ese día se siguen registrando y salen como pendientes.

#### T1-08 — La lista del supervisor

**Quién:** S1 · **Dónde:** web, Sales analysis (*Análisis de ventas*) › **Visit reports** (*Informes de visitas*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Entre con el período por omisión (7 días) | — |
| 2 | Filtre por vendedor V1 y por estado Sometido | — |
| 3 | Escriba en el buscador el nombre de V1 | — |
| 4 | Ordene por Fecha | — |
| 5 | Use el menú de la tabla para exportar CSV, PDF y Excel | — |
| Al final | Compare con lo esperado | tarjetas Informes, Sometidos, En borrador, Visitas y Visitas pendientes; tabla con Fecha, Vendedor, Ruta, Estado, Sometido el, Visitas, Completas, Pendientes, Pedidos, Total y Seguimientos; los tres formatos descargan. |

**Mire también (otros módulos):** Un día con visitas que nadie llenó sale en **Draft** (*Borrador*); el período máximo es de 93 días.

#### T1-09 — El detalle: resumen, órdenes del día, visitas y seguimiento

**Quién:** S1 · **Dónde:** web, Visit reports (*Informes de visitas*) › abrir el informe de V1

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Mire las tres secciones y el resumen narrativo | — |
| 2 | Pulse **Download PDF** (*Descargar PDF*) | — |
| 3 | Pulse **Export to Excel** (*Exportar a Excel*) | — |
| Al final | Compare con lo esperado | • **1. Resumen del día** (visitas con y sin orden, órdenes, ventas, cobros, cierres telefónicos, propuestas, tiempo en clientes y promedio por visita, seguimientos; ventas por término de pago, barreras, oportunidades de seguimiento)<br>• **2. Órdenes del día** (cliente, pueblo, producto/oferta, cantidad, pago, número, total)<br>• **3. Visitas y seguimiento** (cliente y pueblo, horario con duración y su origen, frecuencia de compra, inventario tipo «M4, T25», orden o razón, encargado, nota, formulario completo o no)<br>• **Narrative summary** (*Resumen narrativo*) en el idioma de la pantalla. El PDF sale carta apaisada<br>• el Excel trae las hojas Resumen, Órdenes del día y Visitas y seguimiento. |

**Mire también (otros módulos):** Las ventas del resumen **coinciden** con la suma de los pedidos del día en Sales orders (*Órdenes de venta*) y con lo que vio V1 en el celular; los pedidos tomados por teléfono salen sin visita con su medio.

#### T1-10 — Reabrir un informe

**Quién:** S1; luego V1 · **Dónde:** web, detalle del informe; luego celular

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Con el informe Sometido, pulse **Reopen** (*Reabrir*) | — |
| 2 | Deje el motivo vacío y confirme | — |
| 3 | Escriba el motivo y pulse **Reopen the report** (*Reabrir el informe*) | — |
| 4 | V1 abre el informe | — |
| Al final | Compare con lo esperado | • sin motivo «Escribe el motivo para reabrir el informe.»<br>• con motivo «Se reabrió el informe de {vendedor}.»<br>• el estado vuelve a Borrador con la marca **Reopened** (*Reabierto*). V1 ve «El supervisor reabrió el informe: «{motivo}». Corrige lo que haga falta y vuelve a someterlo.» y recibe el aviso «Tu informe de visitas del … se reabrió». V1 corrige y vuelve a someter (T1-07). |

**Mire también (otros módulos):** El motivo queda en el historial y en el informe; el botón Reabrir solo sale con el informe Sometido.

#### T1-11 — El PDF del informe en el celular

**Quién:** V1 · **Dónde:** celular, Daily report (*Informe del día*) › **View PDF** (*Ver PDF*) / **Share PDF** (*Compartir PDF*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Con señal, abra el PDF y compártalo a un destino propio | es el mismo PDF que ve S1 (T1-09), en el idioma de la app; el título de compartir es «Informe de visitas {fecha}». Sin señal: «Sin señal: no se pudo preparar el PDF. Inténtalo cuando tengas conexión.» |

**Mire también (otros módulos):** Ninguno en otros módulos.

#### T1-12 — Cierre del día

**Quién:** V1 · **Dónde:** celular, Daily report (*Informe del día*) › **End of day** (*Cierre del día*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Escriba «Route or towns covered» (*Ruta o pueblos recorridos*) (por ejemplo «Bayamón, Cataño») y «Actions for tomorrow» (*Acciones para mañana*) | — |
| 2 | Salga del campo | — |
| 3 | Salga y vuelva a entrar | — |
| Al final | Compare con lo esperado | se guardan al salir del campo y quedan escritos al volver. |

**Mire también (otros módulos):** Salen en el informe que ve S1 (T1-09) cuando el día se somete.

### T2 — Autorización del cambio de término de pago (requerimiento 2)

**Manual:** [70 §13](manual/70-autorizacion-de-ventas-a-clientes-con-vencido.md) y [48 §12](manual/48-pedido-guiado.md). **Preparación:** V2 (puede cambiar el término, no aprobarlo), S1 y O1 (aprueban), CLI-A con Crédito 30 días, inventario de PROD-A1 anotado.

#### T2-01 — El vendedor pide un término distinto y la orden sigue su curso

**Quién:** V2 · **Dónde:** web, Sales (*Ventas*) › New order (*Nueva orden*) (paso **Client** (*Cliente*), «Payment method» (*Forma de pago*) y «Credit term» (*Término del crédito*))

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Escoja CLI-A | — |
| 2 | Cambie el término del crédito a **Crédito 60 días** y escriba el motivo | — |
| 3 | Mire el aviso bajo la forma de pago | — |
| 4 | Agregue 5 de PROD-A1 y pulse **Send order** (*Enviar pedido*) | — |
| Al final | Compare con lo esperado | • aviso «Al enviar la orden, este cambio queda pendiente de aprobación…»<br>• al terminar «Se pidió autorización para cambiar el término de pago a Crédito (60 días); la orden sigue su curso y quedará pendiente hasta que se apruebe.» La orden queda **Requested** (*Solicitada*) con el chip **«Payment term change pending approval»** (*Pendiente de autorización del cambio de término*). |

**Mire también (otros módulos):**
- **Inventory** (*Inventario*): PROD-A1 baja 5 en Disponible y sube 5 en Reservado (se reserva completa).
- **Picking & packing** (*Recolección y empaque*): la orden **no** aparece ni en el tablero de despacho.
- **Billing** (*Facturación*): no se factura (aunque la base sea «al solicitar»).
- **Notices** (*Avisos*): S1 y O1 reciben «Orden OV-… : cambio de término de pago por aprobar» en la campana.

#### T2-02 — El vendedor sin el permiso no puede cambiar el término

**Quién:** V1 · **Dónde:** web, New order (*Nueva orden*) (paso **Client** (*Cliente*))

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Escoja CLI-A y mire el campo de la forma de pago/término | el término sale **fijo** con el del cliente («Es la forma de pago del cliente. Solo quien tiene el permiso «Cambiar términos de pago» puede cambiarla.»). |

**Mire también (otros módulos):** Si se intenta por el API, la respuesta es 403 `Falta el permiso 'sales.payment.loosen'.` (solo equipo técnico).

#### T2-03 — La cola de autorizaciones

**Quién:** S1 · **Dónde:** web, Sales (*Ventas*) › **Pending authorization** (*Pendientes de autorización*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Busque la orden de T2-01 | — |
| 2 | Mire la columna **Type** (*Tipo*) | — |
| 3 | Use el filtro **Type** con «Payment term» (*Término de pago*) y con «Overdue» (*Vencido*) | — |
| 4 | Abra el detalle | — |
| Al final | Compare con lo esperado | la fila tiene el tipo **Payment term** y «Pide Crédito (60 días) · cliente: 30 días»; el filtro separa Vencido y Término de pago; el detalle explica «La orden ya está solicitada y con su inventario reservado…». |

**Mire también (otros módulos):** V2 (el vendedor) ve en su cola solo las suyas.

#### T2-04 — Aprobar

**Quién:** S1 (o O1) · **Dónde:** web, Pending authorization (*Pendientes de autorización*) › fila › **Authorize** (*Autorizar*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Escriba un comentario (opcional) y confirme | la orden sigue con **Crédito 60 días**, el chip desaparece y **ya se puede despachar y facturar**; V2 recibe «Término de pago de la orden OV-…: aprobado». |

**Mire también (otros módulos):**
- **Picking & packing** (*Recolección y empaque*): la orden aparece y A1 la puede recolectar.
- **Billing** (*Facturación*): la factura sale con el término aprobado. La ficha de CLI-A **no** cambia su término (el cambio es solo de la orden).

> LUIS: el manual (capítulo 70, §13) habla de «Aprobar», pero el botón de la pantalla se llama «Authorize» (*Autorizar*). Confirme si ese nombre es el definitivo (ver sección 7, duda 3).

#### T2-05 — Rechazar

**Quién:** S1 · **Dónde:** web, Pending authorization (*Pendientes de autorización*) › **Reject** (*Rechazar*) (con una segunda orden como la de T2-01)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Rechace sin motivo | — |
| 2 | Rechace con el motivo «Prueba de rechazo» | — |
| Al final | Compare con lo esperado | • sin motivo «Escriba el motivo del rechazo.» (400)<br>• con motivo «Se rechazó la solicitud de la orden OV-….» La orden **vuelve a la forma de pago del perfil del cliente** (Crédito 30 días) y sigue su curso<br>• la bitácora dice «Cambio de término de pago a … rechazado por …: … La orden vuelve a la forma de pago del cliente (…).» V2 recibe «Término de pago de la orden OV-…: rechazado». |

**Mire también (otros módulos):** El inventario sigue reservado; la orden ya se puede despachar con el término del cliente.

#### T2-06 — Qué bloquea mientras está pendiente

**Quién:** O1 o A1; luego V2 · **Dónde:** web, orden pendiente (nueva, como T2-01)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Intente despachar la orden desde su ficha | — |
| 2 | Mire Picking & packing (*Recolección y empaque*) y el tablero de despacho | — |
| 3 | Cancele la orden (V2 desde la web o la app) | — |
| Al final | Compare con lo esperado | el despacho responde 422 «La orden espera la autorización del cambio de término de pago: no se despacha ni se factura hasta que se apruebe o se rechace.»; la orden no sale en recolección ni en despacho. Cancelar **sí** se puede y la solicitud queda retirada. |

**Mire también (otros módulos):** Al cancelar, el inventario reservado se libera; la solicitud sale de la cola de S1.

#### T2-07 — Retirar la solicitud

**Quién:** V2 (quien la pidió) · **Dónde:** web, orden pendiente › retirar la solicitud (también lo puede S1/O1)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Retire la solicitud | la orden vuelve a la forma de pago del cliente y el chip desaparece; la solicitud sale de la cola. |

**Mire también (otros módulos):** No queda nada pendiente en la cola de S1; el inventario sigue reservado.

#### T2-08 — Desde el celular

**Quién:** V2; luego S1 · **Dónde:** celular, New order (*Nuevo pedido*) (donde sale «Client payment method» (*Forma de pago del cliente*)) y My orders (*Mis pedidos*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Tome un pedido de CLI-A con un término distinto y el motivo | — |
| 2 | Envíe | — |
| 3 | Abra My orders | — |
| 4 | S1 aprueba en la web | — |
| Al final | Compare con lo esperado | • el texto «Al enviar el pedido, este cambio queda pendiente de aprobación…»<br>• **My orders** muestra el chip «Payment term change pending approval» (*Pendiente de autorización del cambio de término*) y el detalle explica qué se pidió<br>• rechazado, el pedido vuelve al término del cliente. |

**Mire también (otros módulos):** Igual que T2-01, T2-04 y T2-05.

#### T2-09 — (Opcional) Caducidad

**Quién:** ADM y el equipo técnico · **Dónde:** Ajustes de la compañía (horas de caducidad; 48 por omisión)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Baje las horas a 1, deje una solicitud sin decidir y espere | la solicitud caduca y la orden **vuelve a la forma de pago del cliente** (nunca se queda detenida); V2 recibe «Término de pago de la orden OV-…: caducado». Aprobar una caducada: 409 «La solicitud de autorización caducó: el vendedor puede volver a pedirla.» |

**Mire también (otros módulos):** Restaure las horas originales al terminar.

> LUIS: este caso necesita bajar las horas de caducidad en los ajustes de la compañía y esperar; se deja como opcional. Hágalo con el equipo técnico y devuelva las horas a 48 al terminar.

### T3 — Fotos en el pedido (requerimiento 3)

**Manual:** [48](manual/48-pedido-guiado.md) (foto del producto en el renglón). El recorrido y las capturas están en `docs/manual/frontend/img/prods-app-fotos-*`.

#### T3-01 — La foto en cada fila y su ampliación

**Quién:** V1 · **Dónde:** celular, Orders (*Pedidos*) › New order (*Nuevo pedido*) › paso **Products** (*Productos*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Escoja CLI-A | — |
| 2 | En la lista, mire PROD-A1 (con foto) | — |
| 3 | Toque la foto | — |
| 4 | Cierre | — |
| Al final | Compare con lo esperado | cada fila con foto muestra el cuadrito; al tocarlo se amplía a pantalla (accesibilidad «Ampliar la foto de {nombre}») y se cierra con «Close the photo» (*Cerrar la foto*) o tocando fuera; el vendedor puede enseñársela al cliente. |

**Mire también (otros módulos):** Ninguno.

#### T3-02 — Producto sin foto

**Quién:** V1 · **Dónde:** celular, paso **Products** (*Productos*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Mire PROD-A2 (sin foto) | el recuadro dice **No photo** (*Sin foto*) y la fila no se rompe ni se estira (misma altura que las demás filas). |

**Mire también (otros módulos):** Ninguno.

#### T3-03 — Foto de la oferta y del kit

**Quién:** V1 · **Dónde:** celular, paso **Products** (*Productos*), arriba de la lista

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Mire la tarjeta de la oferta vigente y toque su foto | la tarjeta lleva el nombre de la oferta, su vigencia, el precio con el chip **Offer** (*Oferta*) y la foto («Foto de la oferta {nombre}») que también se amplía; un kit sin foto usa la de su primera pieza con foto. |

**Mire también (otros módulos):** Agregue la oferta al carrito y comprobar que el carrito conserva la foto/descripción.

#### T3-04 — En la web

**Quién:** V1 · **Dónde:** web, New order (*Nueva orden*) › paso **Products** (*Productos*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Mire el cuadrito de foto de PROD-A1 | — |
| 2 | Pase el ratón, enfóquelo o tóquelo | — |
| Al final | Compare con lo esperado | cuadrito de unos 44 px del alto del renglón; al pasar el ratón se ve grande; los productos sin foto no dejan hueco raro. |

**Mire también (otros módulos):** Ninguno.

### T4 — «Todos» por omisión en las marcas (requerimiento 4)

#### T4-01 — En el celular

**Quién:** V1 · **Dónde:** celular, New order (*Nuevo pedido*) › paso **Products** (*Productos*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Escoja CLI-A y avance al paso **Products** | — |
| 2 | Mire la pestaña activa y el subtítulo | — |
| Al final | Compare con lo esperado | la pestaña **All** (*Todos*) está activa; el subtítulo dice «All products» (*Todos los productos*); se ven los productos y ofertas de **todas** las marcas. |

**Mire también (otros módulos):** Ninguno.

#### T4-02 — Filtrar por una marca y volver

**Quién:** V1 · **Dónde:** celular, paso **Products** (*Productos*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Toque `PRUEBA-MARCA-B` | — |
| 2 | Toque **All** (*Todos*) de nuevo | — |
| 3 | En **All**, escriba en **Search by SKU or name** (*Buscar por SKU o nombre*) el SKU de un producto de la marca A | — |
| Al final | Compare con lo esperado | al tocar una marca solo salen sus productos («Todos los productos de PRUEBA-MARCA-B»); **All** vuelve a mostrar todo; el buscador en Todos encuentra productos de cualquier marca; sin resultados «Ningún producto coincide.» |

**Mire también (otros módulos):** Ninguno.

#### T4-03 — En la web

**Quién:** V1 · **Dónde:** web, New order (*Nueva orden*) › paso **Products** (*Productos*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Entre al paso **Products** (antes siempre quedaba escogida la primera marca) | la pestaña **All** (*Todos*) viene activa y muestra productos de todas las marcas; escoger una marca los filtra. |

**Mire también (otros módulos):** Ninguno.

#### T4-04 — Pedir productos de dos marcas desde «Todos»

**Quién:** V1 · **Dónde:** celular o web, paso **Products** (*Productos*) › carrito

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | En **All** (*Todos*), agregue 3 de un producto de la marca A y 6 de PROD-PAQ6 (marca B) | — |
| 2 | Abra el carrito | — |
| Al final | Compare con lo esperado | el carrito suma las dos líneas con sus cantidades y precios. |

**Mire también (otros módulos):** Al enviar, las dos líneas reservan inventario (T6-05).

### T5 — Visita sin GPS (requerimiento 5)

**Manual:** [68 §3.10](manual/68-ruta-del-vendedor.md). **Preparación:** V1 sin jornada abierta, CLI-A y CLI-B con ubicación guardada (anotar la ubicación de cada una).

#### T5-01 — Registrar una visita sin encender el GPS

**Quién:** V1 (`sales.fieldtrack`) · **Dónde:** celular, **Visit route** (*Ruta de visitas*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Con la jornada **sin abrir**, pulse **Record visit (no GPS)** (*Registrar visita (sin GPS)*) | — |
| 2 | Busque y toque CLI-A | — |
| 3 | En «¿Cuándo llegó?» toque «Hace 30 min» | — |
| 4 | En «¿Ya salió?», deje «I'm still here» (*Sigo aquí*) | — |
| 5 | Pulse **Record** (*Registrar*) | — |
| Al final | Compare con lo esperado | no se pide permiso de ubicación; la app dice «Visita a {cliente} registrada sin rastreo.»; la visita sale con el distintivo **No tracking** (*Sin rastreo*) en la sección «Visits without tracking» (*Visitas sin rastreo*). |

**Mire también (otros módulos):** **Rutas/GPS:** la ubicación guardada de CLI-A **no cambia**. **Web** (Sales analysis (*Análisis de ventas*) › Seller route (*Ruta del vendedor*)): aparece la jornada **«No tracking»** (*Sin rastreo*) del día, sin mapa, con el aviso «Jornada «Sin rastreo»: las visitas se registraron sin GPS; no hay camino ni ubicaciones que pintar.»; la visita sale con Origen **No tracking**, sin distancia ni km; debajo del mapa «Visitas sin rastreo que no salen en el mapa: N.»

#### T5-02 — Marcar la salida y la duración

**Quién:** V1 · **Dónde:** celular, Visit route (*Ruta de visitas*) › «Visits without tracking» (*Visitas sin rastreo*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Antes de marcar salida, mire si hay duración | — |
| 2 | Pulse **Mark departure** (*Marcar salida*) | — |
| Al final | Compare con lo esperado | sin salida **no hay duración** (nunca se estima en una visita sin rastreo); al marcarla aparece la duración **Measured** (*Medida*). |

**Mire también (otros módulos):** La web muestra la duración solo si se marcó la salida.

#### T5-03 — Con una jornada abierta

**Quién:** V1 (en la calle) · **Dónde:** celular

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Con el GPS real, pulse **Start workday** (*Iniciar jornada*) en «Follow me» (*Persígueme*) (o «Arrivals only» (*Solo llegadas*)) | — |
| 2 | Pulse **Record visit (no GPS)** (*Registrar visita (sin GPS)*) para CLI-B | — |
| 3 | Pulse **End workday** (*Terminar jornada*) | — |
| Al final | Compare con lo esperado | la visita va **a esa jornada**, sin ubicación: no corta el camino ni cuenta en los km. |

**Mire también (otros módulos):** En la web la jornada muestra la visita en la tabla con Origen «No tracking» (*Sin rastreo*) y los km de la jornada no cambian por ella.

#### T5-04 — Llegada con «Ya salí (ahora)»

**Quién:** V1 · **Dónde:** celular, Record visit (no GPS) (*Registrar visita (sin GPS)*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Con «Now» (*Ahora*) marcado en «¿Cuándo llegó?», mire si se ofrece «I left (now)» (*Ya salí (ahora)*) | — |
| 2 | Escoja «Hace 15 min» y pulse **I left (now)** | — |
| Al final | Compare con lo esperado | «I left (now)» solo se ofrece si la llegada **no** fue «Now»; la visita queda con llegada y salida y su duración. |

**Mire también (otros módulos):** La duración sale en el informe del día (T1-01) con origen Medida.

#### T5-05 — La visita sin GPS entra al informe del día

**Quién:** V1 · **Dónde:** celular, Daily report (*Informe del día*) › **Add visit** (*Agregar visita*) (solo hoy)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Agregue una visita a CLI-C con el mismo formulario | es el mismo «Record visit (no GPS)» (*Registrar visita (sin GPS)*): se busca cualquier cliente por número, nombre o teléfono; la visita aparece como **Pending** (*Pendiente*) hasta que se conteste. |

**Mire también (otros módulos):** Cuenta en «Visits» (*Visitas*) del informe y en Seller route (*Ruta del vendedor*).

### T6 — Se vende solo por paquete (requerimiento 6)

**Manual:** [06](manual/06-inventario-y-almacen.md) (casilla) y [48](manual/48-pedido-guiado.md). **Preparación:** PROD-PAQ6 (casilla marcada con paquete de venta de 6), PROD-EMP6 (empaque de 6, sin casilla).

#### T6-01 — La casilla en el producto

**Quién:** ADM · **Dónde:** web, Products & inventory (*Productos e inventario*) › Edit product (*Editar producto*) › bloque **Prices** (*Precios*), junto al precio de venta (desde el 2026-12-30 ya no está junto al empaque)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | En un producto **sin empaque**, mire en **Prices** (*Precios*) la casilla **Sold by pack only** (*Se vende solo por paquete*) y, a su lado, **Units per sale pack** (*Unidades del paquete de venta*) | — |
| 2 | Marque la casilla, escriba 6 en **Units per sale pack** y guarde | — |
| 3 | Marque la casilla, deje las unidades vacías y guarde | — |
| Al final | Compare con lo esperado | la casilla **se puede marcar aunque el producto no tenga empaque** (ya no depende de él); el campo de las unidades se habilita al marcarla y se vacía al desmarcarla; con 6 muestra «On orders it is ordered 6 at a time.» (*En los pedidos se pide de 6 en 6.*); sin unidades, al guardar sale bajo el campo «Specify how many units the sale pack contains.» (*Indique cuántas unidades trae el paquete de venta.*). |

**Mire también (otros módulos):** Por el API, marcarla sin unidades (`sellByPack` sin `salePackQty`) en un producto sin empaque da 400 «Indique cuántas unidades trae el paquete de venta.» (solo equipo técnico). Si el precio del cliente sale de una lista o de una oferta, la regla que vale es la de ese renglón, no la de la ficha (manual [47 §11](manual/47-precios-y-ofertas.md)).

#### T6-02 — Pedir de 6 en 6 en la web

**Quién:** V1 · **Dónde:** web, New order (*Nueva orden*) › Productos

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Mire el renglón de PROD-PAQ6 | — |
| 2 | Pulse «Agregar un paquete de …» dos veces | — |
| 3 | Pulse «Quitar un paquete de …» | — |
| 4 | Teclee `2` en la cantidad | — |
| 5 | Corrija a `12` | — |
| Al final | Compare con lo esperado | • el renglón dice en chico **«Paquete de 6»**<br>• **+** y **−** saltan de 6 en 6 (6, 12, 6)<br>• con `2` sale en rojo bajo el renglón «La cantidad de {SKU} debe ser múltiplo de 6 (paquete de 6 unidades). Por ejemplo: 6, 12, 18.» y **Next** (*Siguiente*) no avanza («Hay cantidades que no son múltiplo de su paquete: corríjalas (el detalle sale en rojo bajo cada producto).»)<br>• con `12` avanza. |

**Mire también (otros módulos):** Ninguno todavía (véase T6-05).

#### T6-03 — Pedir de 6 en 6 en el celular

**Quién:** V1 · **Dónde:** celular, paso **Products** (*Productos*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Agregue PROD-PAQ6 con **+** y **−** («Un paquete más de {nombre}», «Un paquete menos de {nombre}») | — |
| 2 | Teclee 2 | — |
| Al final | Compare con lo esperado | «Paquete de 6» en el renglón y en el carrito; **+/−** saltan de paquete en paquete; con 2 sale en rojo «La cantidad de {SKU} debe ser múltiplo de 6 (paquete de 6 unidades). Por ejemplo: 6, 12, 18.» y no deja avanzar ni enviar. |

**Mire también (otros módulos):** Ninguno.

#### T6-04 — Desde una cantidad suelta

**Quién:** V1 · **Dónde:** web o celular

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Teclee `7` y pulse **+** | — |
| 2 | En otra prueba, teclee `7` y pulse **−** | — |
| Al final | Compare con lo esperado | de 7, **+** da 12 y **−** da 6 (van al múltiplo de al lado). |

**Mire también (otros módulos):** Ninguno.

#### T6-05 — Reserva en unidades, no en paquetes

**Quién:** V1; luego ADM · **Dónde:** pedido de 12 de PROD-PAQ6 (dos paquetes) y **Send order** (*Enviar pedido*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Envíe el pedido | — |
| 2 | Mire PROD-PAQ6 en Products & inventory (*Productos e inventario*) | — |
| Al final | Compare con lo esperado | el pedido queda con cantidad **12** (unidad base). |

**Mire también (otros módulos):**
- **Inventory** (*Inventario*): Reservado sube **12** y Disponible baja 12 (no 2).
- **Picking & packing** (*Recolección y empaque*): A1 recolecta 12 unidades.
- **PDF y factura:** cantidad 12.

#### T6-06 — Un producto con empaque pero sin la casilla

**Quién:** V1 · **Dónde:** pedido, PROD-EMP6

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Pida 2 de PROD-EMP6 | se acepta (se sigue pidiendo de a uno); no dice «Paquete de». |

**Mire también (otros módulos):** Ninguno.

#### T6-07 — Modificar una orden ya solicitada

**Quién:** O1 (`sales.modify`) · **Dónde:** web, Modificar una orden con PROD-PAQ6 (12) › cambiar a 4

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Ponga `4` y guarde | — |
| 2 | Luego poner `18` | — |
| Al final | Compare con lo esperado | con 4, 400 «La cantidad de {SKU} debe ser múltiplo de 6 (paquete de 6 unidades). Por ejemplo: 6, 12, 18.» (en la vista previa sale como bloqueo); con 18 se acepta. |

**Mire también (otros módulos):** Con 18 la reserva sube a 18.

#### T6-08 — (Opcional) Importar la casilla

**Quién:** ADM · **Dónde:** web, importación de productos, columna «Sold by pack only (YES/NO)» (*Se vende solo por paquete (SÍ/NO)*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Importe una fila con `SÍ`, otra con `NO`, una vacía y una con `quizás` | SÍ/NO (también 1/0, true/false) se aplican; vacía deja el producto como está; `quizás` da error de fila «Indique si se vende solo por paquete con SÍ o NO (también 1 o 0).» |

**Mire también (otros módulos):** Ninguno.

### T7 — Precio ajustado y precio mínimo (requerimiento 7)

**Manual:** [55 §13](manual/55-precios-especiales-y-ofertas.md) y [48 §11](manual/48-pedido-guiado.md). **Preparación:** CLI-A con PROD-A1 a 10.00, ajuste permitido, mínimo 8.00.

#### T7-01 — Configurar el ajuste y el mínimo

**Quién:** S1 (`sales.pricelist`) · **Dónde:** web, Clients & contracts (*Clientes y contratos*) › ficha de CLI-A › **Special prices** (*Precios especiales*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Pulse **Add special price** (*Agregar precio especial*) para PROD-A1 a 10.00 | — |
| 2 | Marque **Allow seller adjustment** (*Permitir ajuste del vendedor*): aparece **Minimum price** (*Precio mínimo*) | — |
| 3 | Guarde con el mínimo vacío | — |
| 4 | Pruebe mínimo 12.00 | — |
| 5 | Guarde con 8.00 | — |
| Al final | Compare con lo esperado | • sin mínimo «Indique el precio mínimo (mayor que cero) para permitir el ajuste del vendedor.» (400)<br>• con 12.00 «El precio mínimo no puede ser mayor que el precio especial.» (400)<br>• con 8.00 se guarda y la tabla muestra el chip **Mín. $8.00**. Quitar la casilla borra el mínimo. En la ficha de una **cadena** la casilla **no** existe (por el API: «El ajuste del vendedor se configura en los precios especiales de un cliente, no de una cadena.»). |

**Mire también (otros módulos):** Al **bajar después el precio** especial por debajo del mínimo (por ejemplo a 7.00) se rechaza con el mismo mensaje del mínimo mayor que el precio.

#### T7-02 — El vendedor baja el precio hasta el mínimo

**Quién:** V1 (sin `sales.price`) · **Dónde:** web, New order (*Nueva orden*) › Productos (CLI-A)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Agregue PROD-A1 | — |
| 2 | Mire la fila | — |
| 3 | Cambie el precio a 9.00 | — |
| 4 | Pulse **Next** (*Siguiente*) y **Send order** (*Enviar pedido*) | — |
| Al final | Compare con lo esperado | el precio es **editable** aunque V1 no tenga `sales.price`, con «Mínimo: $8.00» bajo el nombre; con 9.00 la línea dice **Adjusted price** (*Precio ajustado*); avanza y se envía. |

**Mire también (otros módulos):** **Totales e IVU** se calculan con 9.00; la orden guarda 9.00 y conserva 10.00 como precio de lista (auditoría); **PDF** (T13) y **factura** salen con 9.00; **Sales analysis** (*Análisis de ventas*) cuenta lo vendido a 9.00.

#### T7-03 — Por debajo del mínimo

**Quién:** V1 · **Dónde:** web, paso **Products** (*Productos*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Escriba 7.50 en el precio de PROD-A1 | en rojo bajo la fila «El precio de {SKU} no puede ser menor que el mínimo permitido para este cliente ($8.00).» y **Next** (*Siguiente*) no avanza («Hay un precio por debajo del mínimo permitido para este cliente: corríjalo para seguir.»). |

**Mire también (otros módulos):** Ninguno (no se guardó nada).

#### T7-04 — No se puede subir del precio de lista

**Quién:** V1 · **Dónde:** web, paso **Products** (*Productos*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Escriba 11.00 | «El precio de {SKU} solo se puede bajar: no puede pasar del precio de lista ($10.00).» y Siguiente no avanza. (Por el API, subirlo sigue dando 403 «Cambiar el precio exige el permiso de precios (sales.price).») |

**Mire también (otros módulos):** Ninguno.

#### T7-05 — Un producto sin la combinación

**Quién:** V1 · **Dónde:** web, paso **Products** (*Productos*) (CLI-A)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Agregue PROD-A2 (CLI-A **no** tiene ajuste para él) | el precio **no** es editable para V1 (precio de lista) y no sale «Minimum» (*Mínimo*). |

**Mire también (otros módulos):** Ninguno.

#### T7-06 — Quien tiene `sales.price` también respeta el mínimo

**Quién:** ADM (con `sales.price`) · **Dónde:** web, New order (*Nueva orden*) con CLI-A

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Ponga 12.00 en PROD-A1 | — |
| 2 | Luego poner 7.50 | — |
| Al final | Compare con lo esperado | 12.00 se acepta (cualquier precio, como siempre); 7.50 da el mismo aviso del mínimo y bloquea Siguiente. |

**Mire también (otros módulos):** Ninguno.

#### T7-07 — En el celular, con y sin conexión

**Quién:** V1 · **Dónde:** celular, paso **Products** (*Productos*) (CLI-A)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Mire la fila de PROD-A1 | — |
| 2 | Escriba 7.50 y luego 9.00 | — |
| 3 | Toque **Update data** (*Actualizar datos*), apague los datos y repita con un pedido sin conexión | — |
| Al final | Compare con lo esperado | la fila trae un campo de precio con teclado numérico y «Lista: $10.00 · Mínimo: $8.00»; con 7.50 el aviso en rojo y Siguiente bloqueado; con 9.00 la fila dice «Adjusted price» (*Precio ajustado*). También sin conexión (el mínimo baja con la descarga). |

**Mire también (otros módulos):** Al reconectar y enviar el pedido guardado, el servidor lo acepta con 9.00.

#### T7-08 — Cambiar de cliente un borrador con precio ajustado

**Quién:** V1 · **Dónde:** web, borrador con PROD-A1 a 9.00 de CLI-A

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Vuelva al paso **Client** (*Cliente*) y cambie a CLI-C | un ajuste que el cliente nuevo no permite (o que queda por debajo de su mínimo) **toma el precio del cliente nuevo**. |

**Mire también (otros módulos):** El total del borrador se recalcula.

#### T7-09 — El mínimo también vale en modificaciones y desde Precios y ofertas

**Quién:** O1 (`sales.modify`); ADM en Precios y ofertas · **Dónde:** web

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Modifique una orden de CLI-A cambiando el precio de PROD-A1 a 7.00 | — |
| 2 | En **Prices and offers** (*Precios y ofertas*), baje el renglón de CLI-A a 7.00 | — |
| Al final | Compare con lo esperado | ambos dan 400 con el mensaje del mínimo («El precio de {SKU} no puede ser menor que el mínimo permitido para este cliente ($8.00).» y «El precio mínimo no puede ser mayor que el precio especial.»). |

**Mire también (otros módulos):** Una oferta o la lista general **más barata** que el mínimo se acepta siempre (esa línea no se puede ajustar).

### T8 — Tipo de precio en el celular (requerimiento 8)

Preparación: CLI-A (precio especial), CLI-C (cadena y regular), un producto con oferta vigente, PROD-A2 con precio de cadena.

#### T8-01 — Las etiquetas coinciden con la web

**Quién:** V1 · **Dónde:** celular, paso **Products** (*Productos*); y web, mismo cliente

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Con CLI-A, mire PROD-A1 | — |
| 2 | Con CLI-C, mire PROD-A2 y otro producto sin lista | — |
| 3 | Mire el producto en oferta | — |
| 4 | Repita en la web (New order (*Nuevo pedido*), o Prices and offers (*Precios y ofertas*)) y compare | — |
| Al final | Compare con lo esperado | • PROD-A1/CLI-A muestra el chip **Special price** (*Precio especial*)<br>• PROD-A2/CLI-C muestra **Chain price** (*Precio de cadena*)<br>• el que tiene oferta, **Offer** (*Oferta*)<br>• el resto, el texto **Regular price** (*Precio regular*). El **precio** y el tipo del celular son **los mismos** que los de la web. |

**Mire también (otros módulos):** El tipo de precio sale también en el PDF de la orden (T13-01) y, si se ajustó, **Adjusted price** (*Precio ajustado*).

#### T8-02 — Cambiar de cliente cambia las etiquetas

**Quién:** V1 · **Dónde:** celular, New order (*Nuevo pedido*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Arme el pedido con CLI-A, vuelva al paso **Client** (*Cliente*), escoja CLI-C y regrese a Productos | los tipos y precios de cada producto se actualizan al cliente nuevo. |

**Mire también (otros módulos):** El carrito recalcula.

#### T8-03 — Sin conexión

**Quién:** V1 · **Dónde:** celular, tras **Update data** (*Actualizar datos*), sin señal

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Tome un pedido sin conexión de CLI-A y CLI-C | las mismas etiquetas y precios que con señal. |

**Mire también (otros módulos):** Al volver la señal y enviar, el servidor acepta los precios (si el precio cambió mientras tanto, el servidor lo dirá).

### T9 — Pedidos parciales: «Confirmar parcial» (requerimiento 9)

**Manual:** [48 §13](manual/48-pedido-guiado.md) y [18 §33](manual/18-ordenes-de-venta.md). **Preparación:** PROD-A1 con 100, anotar Disponible y Reservado.

#### T9-01 — Armar un pedido parcial en la web

**Quién:** V1 · **Dónde:** web, New order (*Nueva orden*) › carrito

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Agregue 10 de PROD-A1 y 10 de PROD-A2 | — |
| 2 | Mire el carrito: **Partial confirmation** (*Confirmar parcial*) viene apagado | — |
| 3 | Enciéndalo | — |
| 4 | En PROD-A1, escriba 4 en **Pending confirmation** (*Por confirmar*); en PROD-A2, escriba 10 | — |
| 5 | Mire el resumen | — |
| Al final | Compare con lo esperado | • apagado por omisión (el pedido se confirma completo)<br>• la línea de PROD-A1 dice **Confirmado: 6** y su importe por confirmar<br>• la de PROD-A2 queda toda por confirmar<br>• el resumen muestra el total **de lo confirmado** y aparte «Pending confirmation (not charged yet)» (*Por confirmar (no se cobra todavía)*). |

**Mire también (otros módulos):** Ninguno hasta enviar.

#### T9-02 — Enviar y qué se procesa

**Quién:** V1; luego A1, O1 · **Dónde:** web, **Send order** (*Enviar pedido*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Envíe el pedido de T9-01 | — |
| 2 | Mire la lista de Sales orders (*Órdenes de venta*), la ficha, el inventario, Picking & packing (*Recolección y empaque*) y Billing (*Facturación*) | — |
| Al final | Compare con lo esperado | mensaje «Se envía lo confirmado. Lo por confirmar se queda en la orden y se confirma o descarta después desde Órdenes de venta.» y al terminar «La orden quedó con líneas por confirmar: confírmelas o descártelas cuando el cliente responda.» La lista muestra el distintivo **With lines pending confirmation** (*Con líneas por confirmar*) y existe el filtro del mismo nombre. |

**Mire también (otros módulos):**
- **Inventory** (*Inventario*): PROD-A1 reserva **6** (no 10); PROD-A2 **no reserva nada**.
- **Picking & packing**: solo 6 de PROD-A1 (la orden no pide nada de PROD-A2).
- **Billing**: la factura lleva solo lo confirmado.
- **IVU y total:** no incluyen lo por confirmar.
- **Sales analysis** (*Análisis de ventas*): lo por confirmar **no** cuenta como vendido.
- **PDF y correo:** no muestran la línea toda por confirmar.

#### T9-03 — La ficha de la orden

**Quién:** V1 (dueño) · **Dónde:** web, ficha de la orden

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Mire las líneas y los totales | distintivo **With lines pending confirmation** (*Con líneas por confirmar*), columna **Pending confirmation** (*Por confirmar*) en las líneas, «Por confirmar: $X (no está en el total)» junto a los totales y el bloque **Pending confirmation** con cada producto, su cantidad, su importe y los botones **Confirm** (*Confirmar*) y **Discard** (*Descartar*). |

**Mire también (otros módulos):** Ninguno.

#### T9-04 — Confirmar una parte (la orden aún no se recolecta)

**Quién:** V1 (dueño) o O1 (`sales.modify`) · **Dónde:** web, ficha › bloque Pending confirmation (*Por confirmar*) › **Confirm** (*Confirmar*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Confirme 2 de PROD-A1 | — |
| 2 | Con PROD-A2 (10 por confirmar) en un producto con existencia baja, confirme más de lo disponible | — |
| 3 | Repita marcando «Si no alcanza el inventario, dejar en backorder lo que falte» | — |
| Al final | Compare con lo esperado | «Se confirmaron 2 de {SKU}.»; la misma línea sube y **reserva** lo confirmado; sin inventario suficiente 409 «No alcanza el inventario de {SKU} para subir la cantidad: …» y, con la casilla, lo que falta queda en **backorder**. |

**Mire también (otros módulos):**
- **Inventory** (*Inventario*): Reservado sube exactamente lo confirmado.
- **Backorders**: lo faltante aparece en la pestaña Backorders. El precio es el que ya tenía la línea.

#### T9-05 — Confirmar cuando ya se recolectó algo

**Quién:** A1 y luego V1 u O1 · **Dónde:** web

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | A1 recolecta y despacha lo confirmado de la orden (parcial) | — |
| 2 | V1/O1 confirma lo que quedaba por confirmar | — |
| Al final | Compare con lo esperado | nace una **orden de adición** solicitada con lo confirmado, con el mismo precio; la orden madre no se toca; la adición sale en la lista **Adiciones** de la ficha. |

**Mire también (otros módulos):** La adición reserva inventario y se recolecta aparte; nada del almacén de la orden madre se reabre.

#### T9-06 — Descartar

**Quién:** V1 (dueño) · **Dónde:** web, bloque Pending confirmation (*Por confirmar*) › **Discard** (*Descartar*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Descarte sin motivo | — |
| 2 | Descarte con un motivo de más de 300 caracteres | — |
| 3 | Descarte con un motivo corto | — |
| Al final | Compare con lo esperado | • «Indique el motivo para descartar lo que estaba por confirmar.» (400)<br>• «El motivo del descarte no puede pasar de 300 caracteres.» (400)<br>• con motivo «Se descartaron {n} de {SKU}.» y la bitácora «… descartó {N} de {SKU} que estaba por confirmar. Motivo: …». Una línea toda por confirmar descartada entera queda **quitada**. |

**Mire también (otros módulos):** **no toca inventario**; el total no cambia.

#### T9-07 — El estatus de la orden mientras queda algo por confirmar

**Quién:** A1, V1 · **Dónde:** web, ficha y Picking & packing (*Recolección y empaque*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Despache todo lo confirmado | — |
| 2 | Mire el estatus | — |
| 3 | Confirme o descarte lo último que quedaba por confirmar | — |
| Al final | Compare con lo esperado | • mientras quede algo por confirmar la orden **no queda «Despachada»**: sigue Parcial (o Solicitada) con su distintivo y **no aparece en el tablero del almacén** si no tiene nada reservado<br>• al resolver lo último pasa a **Shipped** (*Despachada*) con el comentario «Se resolvió lo que estaba por confirmar.» |

**Mire también (otros módulos):** La factura solo lleva lo confirmado.

#### T9-08 — Celular: armar y resolver

**Quién:** V1 · **Dónde:** celular, carrito; luego My orders (*Mis pedidos*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | En el carrito, toque **Partial confirmation** (*Confirmar parcial*) | — |
| 2 | En una línea, escriba **Pending confirmation** (*Por confirmar*) | — |
| 3 | Mire «Confirmado: N» y «Por confirmar: $X» | — |
| 4 | Envíe | — |
| 5 | En My orders, abra la orden y pulse **Confirm** (*Confirmar*) en una parte (con «Si no alcanza el inventario, dejar en backorder lo que falte») y **Discard** (*Descartar*) en otra, con motivo | — |
| 6 | Apague con **Confirm the whole order** (*Confirmar todo el pedido*) en otro borrador | — |
| Al final | Compare con lo esperado | • el carrito dice «Se envía lo confirmado…»<br>• My orders muestra el distintivo y el detalle trae el bloque **Pending confirmation** con **Confirm** y **Discard**<br>• al apagar el modo, lo por confirmar se borra y el pedido vuelve a ir completo. Sin señal: «Offline» (*Sin señal*). |

**Mire también (otros módulos):** Igual que T9-02, T9-04 y T9-06.

#### T9-09 — Validaciones al armar

**Quién:** V1 · **Dónde:** web o celular, carrito con Partial confirmation (*Confirmar parcial*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Ponga todo por confirmar | «Todo el pedido está por confirmar: confirme al menos un producto para enviarlo.» |
| 2 | Ponga más por confirmar que la cantidad | «Lo por confirmar no puede ser negativo ni pasar de la cantidad del producto.» |
| 3 | Ponga 2.5 decimales de más (por ejemplo 0.0005) | «Lo por confirmar admite como máximo 3 decimales.» |
| 4 | En PROD-PAQ6, ponga 4 por confirmar | «Lo por confirmar también va en múltiplos del paquete.» En todos Siguiente/Enviar no avanza. |

**Mire también (otros módulos):** Ninguno.

### T10 — Editar y borrar mis pedidos desde el celular (requerimiento 10)

**Manual:** [48 §10](manual/48-pedido-guiado.md). **Preparación:** V1 con un borrador con productos, un borrador vacío, un pedido solicitado, uno recolectado (A1 lo recolectó) y uno con un cambio esperando aprobación.

#### T10-01 — Qué botones salen

**Quién:** V1 · **Dónde:** celular, Orders (*Pedidos*) › **My orders** (*Mis pedidos*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Mire la fila de cada pedido | • Borrador → **Edit** (*Editar*) y **Delete** (*Borrar*)<br>• Solicitado → **Change** (*Cambiar*) y **Delete**<br>• Solicitado con un cambio por aprobar → solo **Delete** y la fila dice «Tiene un cambio esperando aprobación: se puede cambiar cuando lo decidan.»<br>• Despachado en parte o despachado → ninguno y «Ya se recolectó en el almacén: no se puede cambiar ni borrar.»<br>• Cancelado → ninguno. |

**Mire también (otros módulos):** Ninguno.

#### T10-02 — Borrar un borrador

**Quién:** V1 · **Dónde:** celular, My orders (*Mis pedidos*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Pulse **Delete** (*Borrar*) en el borrador **vacío** y confirme | — |
| 2 | Pulse **Delete** en el borrador **con productos** | — |
| Al final | Compare con lo esperado | • pide «¿Borrar el borrador OV-…?» con el texto de lo que va a pasar y **Yes, delete the draft** (*Sí, borrar el borrador*) / **No, go back** (*No, volver*)<br>• el vacío «Se borró el borrador OV-….»<br>• el que tenía productos «Se descartó el borrador OV-…: queda en «Cancelados».» (queda Cancelada con el comentario «Borrador descartado por el vendedor desde la app.»). |

**Mire también (otros módulos):** Ninguno llega al almacén; no se reservó nada.

#### T10-03 — Borrar un pedido solicitado (se cancela)

**Quién:** V1 · **Dónde:** celular, My orders (*Mis pedidos*) › pedido solicitado con inventario reservado › **Delete** (*Borrar*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Anote Disponible y Reservado de los productos | — |
| 2 | Pulse **Delete** › «¿Borrar el pedido OV-…?» › **Yes, cancel the order** (*Sí, cancelar el pedido*) | — |
| Al final | Compare con lo esperado | «Se canceló el pedido OV-… y se liberó el inventario.»; queda en «Cancelled» (*Cancelados*). |

**Mire también (otros módulos):**
- **Inventory** (*Inventario*): se libera **exactamente** lo reservado (Reservado baja, Disponible sube lo mismo).
- **Backorders**: el backorder de esa orden se borra.
- **Picking & packing** (*Recolección y empaque*): la orden ya no aparece.
- **Notices** (*Avisos*): sale el aviso «Orden de venta cancelada».
- **Web:** estatus Cancelada, historial «Pedido cancelado por el vendedor desde la app, antes de recolectarse.»
- **Sales analysis** (*Análisis de ventas*): deja de contarse.
- **Collections** (*Cobros*): si tenía un cambio de término o autorización pendiente, se retira.

#### T10-04 — Cambiar un pedido solicitado

**Quién:** V1 · **Dónde:** celular, My orders (*Mis pedidos*) › **Change** (*Cambiar*) («Cambiar el pedido OV-…»)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Baje la cantidad de un producto con **−** | — |
| 2 | Pulse **Remove** (*Quitar*) en otro producto | — |
| 3 | Cambie la **Delivery** (*Entrega*) | — |
| 4 | Deje vacío **¿Quién lo pidió en el cliente?** y **Reason for the change** (*Motivo del cambio*) y guarde | — |
| 5 | Llene «¿Quién lo pidió en el cliente?», «¿Cómo lo pidió?» y el motivo, y pulse **Save changes** (*Guardar cambios*) | — |
| Al final | Compare con lo esperado | • sin quién ni motivo la app no deja guardar («Escriba quién lo pidió en el cliente.», «Escriba el motivo del cambio.»; por el API 400 «Indique quién autorizó el cambio en el cliente.» / «Indique el motivo de la modificación.»)<br>• con todo «Se guardó el cambio del pedido OV-….»<br>• **Remove** se deshace con **Order again** (*Volver a pedir*)<br>• si no cambió nada: «No cambió nada: cambie una cantidad, quite un producto o cambie la entrega.» |

**Mire también (otros módulos):**
- **Inventory** (*Inventario*): se libera la diferencia de lo que bajó o quitó.
- **Web:** queda una **modificación** en el historial de la orden con quién autorizó, cómo y el motivo, a nombre de V1; el total se recalcula. Subir una cantidad reserva lo que haya y, si falta, sale el mensaje del servidor con el botón **Leave what is missing on backorder** (*Dejar lo que falte en backorder*).

#### T10-05 — Cambio que necesita aprobación

**Quién:** V1; luego O1/S1 · **Dónde:** celular; web

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Haga un cambio de un pedido de una compañía/cliente que pida segunda aprobación | — |
| 2 | Guarde | — |
| Al final | Compare con lo esperado | «El cambio del pedido OV-… quedó esperando aprobación: se aplica cuando lo aprueben.»; la fila de My orders (*Mis pedidos*) queda solo con **Delete** (*Borrar*) y el texto de T10-01; al aprobar en la web el cambio se aplica. |

**Mire también (otros módulos):** Mientras espera no se puede cambiar otra vez (409 «El pedido tiene un cambio esperando aprobación: espere la decisión antes de cambiarlo otra vez.»).

#### T10-06 — Pedido ya recolectado

**Quién:** A1; luego V1 · **Dónde:** web; celular

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | A1 recolecta o despacha algo del pedido | — |
| 2 | V1 actualiza My orders (*Mis pedidos*) | — |
| Al final | Compare con lo esperado | la fila dice «Ya se recolectó en el almacén: no se puede cambiar ni borrar.» y no trae botones; el cambio lo hace la oficina de ventas en la web (Modificar). |

**Mire también (otros módulos):** Ninguno.

#### T10-07 — Un pedido que no es mío

**Quién:** V1b · **Dónde:** celular, My orders (*Mis pedidos*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Mire la lista de V1b | — |
| 2 | (equipo técnico: intente `own-delete` de un pedido de V1 con la sesión de V1b) | — |
| Al final | Compare con lo esperado | V1b **no ve** los pedidos de V1; por el API: 403 «Solo puede cambiar o borrar los pedidos que usted tomó.» |

**Mire también (otros módulos):** Ninguno.

#### T10-08 — Sin señal

**Quién:** V1 · **Dónde:** celular en modo avión, My orders (*Mis pedidos*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Mire los botones y el aviso de arriba | los botones se apagan y arriba sale «Sin señal: para cambiar o borrar un pedido hace falta conexión.» (no hay cola: se hace cuando vuelva la señal). |

**Mire también (otros módulos):** Ninguno.

#### T10-09 — (Con dos personas) El almacén recolecta mientras se edita

**Quién:** V1 en el celular y A1 en la web · **Dónde:** My orders (*Mis pedidos*) › Cambiar; Picking & packing (*Recolección y empaque*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | V1 abre «Cambiar el pedido» y no guarda | — |
| 2 | A1 recolecta | — |
| 3 | V1 pulsa **Save changes** (*Guardar cambios*) | — |
| Al final | Compare con lo esperado | 422 «El pedido ya se recolectó en el almacén: ya no lo puede cambiar ni borrar. Si hace falta un cambio, pídaselo a la oficina de ventas.» (el servidor nunca reabre un empaque ni deshace una recolección). |

**Mire también (otros módulos):** La recolección de A1 sigue intacta.

#### T10-10 — Paquete en el cambio

**Quién:** V1 · **Dónde:** celular, Cambiar un pedido con PROD-PAQ6 (12)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Toque **−** repetidamente | — |
| 2 | Luego tocar **Remove** (*Quitar*) y **Order again** (*Volver a pedir*) | — |
| Al final | Compare con lo esperado | dice «Paquete de 6» y **−/+** van de paquete en paquete; **nunca baja de un paquete** (para sacarlo se usa **Remove**). |

**Mire también (otros módulos):** Ninguno.

### T11 — Medio del pedido (requerimiento 11)

**Manual:** [48](manual/48-pedido-guiado.md) (Medio del pedido).

#### T11-01 — En el celular

**Quién:** V1 · **Dónde:** celular, New order (*Nuevo pedido*) › paso **Delivery** (*Entrega*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Mire «Order medium» (*Medio del pedido*) | — |
| 2 | Toque «Phone call» (*Llamada telefónica*) | — |
| 3 | Tóquelo otra vez | — |
| 4 | Escójalo de nuevo y envíe el pedido | — |
| Al final | Compare con lo esperado | vienen los chips «In-person visit» (*Visita presencial*) (escogido por omisión en la app), «Phone call», «Text message / WhatsApp» (*Mensaje de texto / WhatsApp*), «Email» (*Correo*) y «Other» (*Otro*); tocar el escogido **lo quita**; es opcional. |

**Mire también (otros módulos):** En la web la ficha de la orden dice **Medio del pedido: Llamada telefónica** y el historial lo registra como un cambio más.

#### T11-02 — En la web

**Quién:** V1 · **Dónde:** web, New order (*Nueva orden*) › paso **Delivery** (*Entrega*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Mire el campo y escoja «Email» (*Correo*) | en la web **no viene ninguno** escogido; con «Email» la ficha lo muestra. |

**Mire también (otros módulos):** El PDF (T13-01) lo muestra en «Datos de la venta».

#### T11-03 — Se conserva en adiciones y modificaciones

**Quién:** O1 · **Dónde:** web, modificar una orden con medio «Phone call» (*Llamada telefónica*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Modifique una cantidad y guarde | — |
| 2 | Mire la ficha | — |
| Al final | Compare con lo esperado | el medio sigue igual. |

**Mire también (otros módulos):** Una orden de adición hereda el de la orden.

#### T11-04 — Un pedido por teléfono sin visita en el informe del día

**Quién:** V1; luego S1 · **Dónde:** celular/web

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Tome un pedido con medio «Phone call» (*Llamada telefónica*) sin visita a ese cliente ese día | — |
| 2 | Mire el informe del día | — |
| Al final | Compare con lo esperado | en **Orders of the day** (*Pedidos del día*) sale «No visit» (*Sin visita*); en la web, en **Orders of the day** (*Órdenes del día*), el cliente sale con «Phone call». |

**Mire también (otros módulos):** Se cuenta en «Orders» (*Órdenes*) y «Sales» (*Ventas*) del resumen pero no en una visita.

#### T11-05 — Pedido sin conexión y orden vieja

**Quién:** V1 · **Dónde:** celular sin señal; web

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Tome un pedido sin conexión con «Email» (*Correo*) y súbalo | — |
| 2 | Abra una orden **anterior** a esta función | — |
| Al final | Compare con lo esperado | el medio viaja con el pedido y aparece en la ficha; las órdenes viejas no traen medio («—» en el PDF), no se rellenan. |

**Mire también (otros módulos):** Ninguno.

### T12 — Duración de las visitas (requerimiento 12)

**Manual:** [68 §3.11, §4.6 y §5.4–5.5](manual/68-ruta-del-vendedor.md). **Preparación:** una jornada con GPS en la calle (o visitas «Llegué a un cliente»).

#### T12-01 — Duración medida

**Quién:** V1 · **Dónde:** celular, Visit route (*Ruta de visitas*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Pulse **Start workday** (*Iniciar jornada*) | — |
| 2 | Pulse **I arrived at a customer** (*Llegué a un cliente*) (CLI-A) | — |
| 3 | Espere unos minutos | — |
| 4 | Pulse **Mark departure** (*Marcar salida*) | — |
| Al final | Compare con lo esperado | la tarjeta muestra «Duración: N min» con el origen **Measured** (*Medida*). |

**Mire también (otros módulos):** El informe del día y la web muestran la misma duración y el mismo origen.

#### T12-02 — Duración estimada

**Quién:** V1 · **Dónde:** celular

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Llegue a CLI-B y **no** marque la salida | — |
| 2 | Llegue a otro cliente | — |
| 3 | Termine la jornada | — |
| Al final | Compare con lo esperado | la visita sin salida muestra duración con el origen **Estimated** (*Estimada*) (sin camino: la hora de llegada de la siguiente visita o el cierre de la jornada; con camino, el último punto cerca del cliente). Una visita sin salida y sin con qué estimar no muestra duración. |

**Mire también (otros módulos):** La web la marca como estimada («Estimated departure» (*Salida estimada*) en Excel).

#### T12-03 — Corregir horas

**Quién:** V1 · **Dónde:** celular, tarjeta de la visita › **Fix times** (*Corregir horas*) (hoja «Fix date and times» (*Corregir fecha y horas*))

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Mire la hoja | — |
| 2 | Cambie **Arrival time** (*Hora de llegada*) con el ícono del reloj | — |
| 3 | Ponga una **Departure time** (*Hora de salida*) anterior a la llegada | — |
| 4 | Ponga una llegada futura | — |
| 5 | Ponga una visita de más de 24 horas | — |
| 6 | Corrija bien y pulse **Save times** (*Guardar horas*) | — |
| Al final | Compare con lo esperado | • la hoja llega **llena** (Fecha de la visita con calendario, Hora de llegada y Hora de salida con reloj; la salida vacía si sigue abierta)<br>• 3) «La hora de salida no puede ser anterior a la llegada.»<br>• 4) «La llegada y la salida no pueden ser futuras.»<br>• 5) «Una visita puede durar a lo sumo 24 horas: revisa la fecha y las horas.»<br>• 6) «Horas de la visita corregidas.» y la duración pasa a **Adjusted by hand** (*Ajustada a mano*). |

**Mire también (otros módulos):** El antes y el después quedan en la bitácora; la duración nueva sale en el informe del día y en la web.

#### T12-04 — Las tarjetas y el detalle en la web

**Quién:** S1 · **Dónde:** web, Sales analysis (*Análisis de ventas*) › **Seller route** (*Ruta del vendedor*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Mire las tarjetas del período | — |
| 2 | Mire la tabla Jornadas | — |
| 3 | Abra el detalle de la jornada | — |
| 4 | Exporte el Excel | — |
| Al final | Compare con lo esperado | • tarjetas **Average per visit** (*Promedio por visita*), **Visits with a sale** (*Visitas con venta*), **Visits without a sale** (*Visitas sin venta*) (además de «Time in visits» (*Tiempo en visitas*))<br>• en la tabla Jornadas las columnas Promedio por visita, Con venta y Sin venta<br>• en el detalle cada visita trae Duración, Origen de la duración (Medida, Estimada o Ajustada a mano), Órdenes («No sale» (*Sin venta*) si no hubo) y Pedidos. El Excel lleva «Visits with a sale», «Visits without a sale», «Average min per visit» (*Min promedio por visita*) y, en «Visits in the period» (*Visitas del período*), «Duration source» (*Origen de la duración*) y «Orders» (*Pedidos*). |

**Mire también (otros módulos):** Los pedidos de cada visita coinciden con los de T12-05.

#### T12-05 — El pedido queda ligado a la visita

**Quién:** V1 · **Dónde:** celular

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Con la visita a CLI-A **abierta**, tome un pedido de CLI-A | — |
| 2 | Tome un pedido de un cliente sin visita | — |
| 3 | Mire la visita y el informe | — |
| Al final | Compare con lo esperado | el pedido de CLI-A queda **ligado a la visita** (la que sigue abierta, o si no la más reciente de ese cliente ese día) y la visita cuenta como **con venta**; el otro queda «No visit» (*Sin visita*). |

**Mire también (otros módulos):** Seller route (*Ruta del vendedor*) muestra Con venta / Sin venta y la duración por pedido; el informe del día (T1-09) coincide.

#### T12-06 — Cambiar el día de una visita sin rastreo

**Quién:** V1 · **Dónde:** celular, Fix times (*Corregir horas*) de una visita **sin rastreo**

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Cambie la **Visit date** (*Fecha de la visita*) a ayer | — |
| 2 | Luego, en una visita **con** rastreo, mueva la llegada fuera de la jornada | — |
| Al final | Compare con lo esperado | la visita sin rastreo pasa a la jornada «No tracking» (*Sin rastreo*) de ese día; en una jornada con rastreo la llegada tiene que caer dentro de la jornada (si no, el servidor lo rechaza). |

**Mire también (otros módulos):** El informe del día de ayer incluye la visita.

### T13 — PDF de la orden de venta (requerimiento 13)

**Manual:** [77](manual/77-pdf-de-la-orden-de-venta.md). Requiere el APK nuevo (sección 1.5). **Preparación:** una orden solicitada de CLI-A con PROD-A1 ajustado a 9.00, una oferta, medio de pedido y término de pago.

#### T13-01 — Ver el PDF y revisar su contenido

**Quién:** V1 (`sales.view`) · **Dónde:** celular, My orders (*Mis pedidos*) › tocar la orden › **View PDF** (*Ver PDF*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Abra el PDF y compárelo con la ficha de la orden en la web | • se abre en el visor del teléfono («Preparando el PDF…» mientras baja). Lleva: encabezado con el logo, nombre, dirección y teléfono de la compañía, «ORDEN DE VENTA», número OV-#####, fecha y fecha requerida<br>• cliente con su código (y dirección y teléfono si la persona tiene `clients.read`)<br>• «Entregar a:» o «Recoge en el almacén:»<br>• vendedor, **medio del pedido**, forma de pago y término de pago<br>• líneas con #, SKU, producto, **tipo de precio** (Oferta, Precio especial, Precio de cadena; el regular sin etiqueta), cantidad, precio e importe<br>• subtotal, cargo de envío, impuesto por componente (IVU estatal y municipal) y total<br>• notas<br>• pie con compañía, número y «Página X de Y». |

**Mire también (otros módulos):** Los montos son **los mismos que la ficha** (no se recalcula nada); **no** salen datos internos (reservado, backorder, costos, márgenes, nombre de la lista de precios, quién autorizó); las líneas quitadas por una modificación no salen; el precio ajustado a 9.00 sale tal cual.

#### T13-02 — Compartir

**Quién:** V1 · **Dónde:** celular, My orders (*Mis pedidos*) › orden › **Share PDF** (*Compartir PDF*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Comparta a su propio WhatsApp o a su Drive personal | se abre la hoja de compartir del sistema con el título «Orden OV-#####»; el archivo se llama `OV-#####.pdf` y pesa unos 50 KB. |

**Mire también (otros módulos):** Ninguno (no se manda nada a clientes reales).

> LUIS: mande el PDF solo a su propio WhatsApp, a su Drive o a «Guardar»; **nunca a un cliente real**.

#### T13-03 — Borrador y cancelada

**Quién:** V1 · **Dónde:** celular, My orders (*Mis pedidos*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Abra el PDF de un borrador que espera autorización | — |
| 2 | Abra el PDF de una orden cancelada | — |
| Al final | Compare con lo esperado | el borrador sale con la marca **BORRADOR** y «Esta orden es un borrador: todavía no se ha enviado.»; la cancelada con **CANCELADA** y «Esta orden se canceló.» (Un borrador normal se sigue en el pedido y no abre el detalle.) |

**Mire también (otros módulos):** Ninguno.

#### T13-04 — Idioma

**Quién:** V1 · **Dónde:** celular, Profile (*Perfil*) › idioma inglés

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Cambie a inglés y vuelva a tocar **View PDF** | las etiquetas del documento salen en inglés; los nombres de productos y clientes salen como están guardados. |

**Mire también (otros módulos):** Vuelva el idioma a español después.

#### T13-05 — Sin señal

**Quién:** V1 · **Dónde:** celular en modo avión, detalle de la orden

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Mire los botones | **View PDF** (*Ver PDF*) y **Share PDF** (*Compartir PDF*) apagados con «El PDF se prepara en el servidor: necesita señal.» Un pedido guardado sin conexión todavía no tiene PDF (primero se envía). |

**Mire también (otros módulos):** Ninguno.

#### T13-06 — Datos vigentes

**Quién:** V1; O1 · **Dónde:** web (modificar) y celular (volver a abrir)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | O1 modifica la cantidad de una línea | — |
| 2 | V1 vuelve a tocar **View PDF** (*Ver PDF*) | — |
| 3 | Luego abrir una orden con una línea toda **por confirmar** | — |
| Al final | Compare con lo esperado | cada toque baja el PDF de nuevo con lo vigente; la línea toda por confirmar **no** aparece. |

**Mire también (otros módulos):** Los totales coinciden con la ficha.

#### T13-07 — Orden larga y logo

**Quién:** V1; ADM · **Dónde:** celular; Settings (*Ajustes*) → Brand (*Marca*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Haga una orden de 30 o más líneas y abra el PDF | — |
| 2 | Revise el logo; suba un logo SVG y vuelva a abrir | — |
| Al final | Compare con lo esperado | la orden larga se parte en páginas con el encabezado de la tabla repetido y los totales y notas al final; el logo en PNG/JPG/WebP sale; un SVG no se dibuja. |

**Mire también (otros módulos):** Restaure el logo original.

#### T13-08 — Quién puede ver el PDF

**Quién:** V1b; O1 · **Dónde:** celular/web

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | V1b intenta ver la orden de V1 | — |
| 2 | O1 baja el PDF por la web si existe el acceso | — |
| Al final | Compare con lo esperado | el PDF tiene el **mismo acceso que el detalle de la orden**: V1b no ve la orden de V1 («No se encontró la orden o ya no tiene acceso a ella.», 404); sin `sales.view` «No tiene permiso para ver esta orden.» (403). |

**Mire también (otros módulos):** Ninguno.

### T14 — Frecuencia de compra (requerimiento 14)

**Manual:** [68 §4.7 y §5.6](manual/68-ruta-del-vendedor.md). **Preparación:** CLI-C con 3 o más compras en días distintos; un cliente con una sola compra; uno sin compras. Anotar las fechas de las compras de CLI-C.

#### T14-01 — La pestaña en Análisis de ventas

**Quién:** S1 (`sales.analysis.view`) · **Dónde:** web, Sales analysis (*Análisis de ventas*) › **Purchase frequency** (*Frecuencia de compra*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Entre (Ventana 6 meses por omisión) | — |
| 2 | Cambie a 3 y a 12 meses | — |
| 3 | Filtre por Ruta | — |
| 4 | Busque CLI-C por código o nombre | — |
| 5 | Exporte CSV, PDF y Excel | — |
| Al final | Compare con lo esperado | • tarjetas «Clients with purchases» (*Clientes con compras*), «With an average» (*Con promedio*), «Due to buy» (*Ya les toca comprar*) y «Total purchased (before tax)» (*Total comprado (sin IVU)*)<br>• columnas Código, Cliente, Ruta, Compras, **Average between purchases** (*Promedio entre compras*) («Cada N días» o «Not enough data» (*Sin datos suficientes*)), **Last purchase** (*Última compra*), **Days since last purchase** (*Días desde la última compra*) (con **Due** (*Ya le toca*) si lleva más días que su promedio), Total comprado y **Where they come from** (*De dónde salen*)<br>• los que llevan más días sin comprar salen primero<br>• la ventana cambia las compras y el promedio. |

**Mire también (otros módulos):** En la URL se guardan `?tab=frequency&months=`.

#### T14-02 — El cálculo es correcto

**Quién:** S1 · **Dónde:** web, fila de CLI-C

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Con las fechas anotadas de las compras, calcule a mano: promedio = (días entre la primera y la última compra de la ventana) ÷ (compras − 1), contando **días distintos** | • el promedio de la pantalla coincide<br>• **dos pedidos el mismo día cuentan como un día**<br>• un cliente con una sola compra o con compras en un solo día dice **Not enough data** (*Sin datos suficientes*) («Hace falta que haya comprado en al menos dos días distintos de la ventana.»)<br>• **no** cuentan borradores ni canceladas ni las adiciones como compra aparte<br>• el monto es subtotal + envío, **sin IVU**. |

**Mire también (otros módulos):** «Days since last purchase» (*Días desde la última compra*) cuenta desde la última compra de **cualquier** fecha hasta hoy.

#### T14-03 — Una compra nueva mueve la frecuencia

**Quién:** V1 (hace el pedido); S1 (mira) · **Dónde:** celular/web

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Anote los números de CLI-C | — |
| 2 | V1 solicita un pedido a CLI-C | — |
| 3 | S1 vuelve a mirar la fila (con la misma ventana) | — |
| Al final | Compare con lo esperado | «Last purchase» (*Última compra*) = hoy, «Days since last purchase» (*Días desde la última compra*) = 0, una compra más, y el promedio se recalcula; **Due** (*Ya le toca*) desaparece. |

**Mire también (otros módulos):** Cancele el pedido y comprobar que **deja de contarse**.

#### T14-04 — El panel en la ficha del cliente

**Quién:** V1 (`sales.view`); S1 · **Dónde:** web, Clients & contracts (*Clientes y contratos*) › ficha de CLI-C › **Purchase frequency** (*Frecuencia de compra*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Mire el panel y cambie el selector de 3, 6 y 12 meses | panel solo informativo con el mismo selector; los números coinciden con la pestaña de Sales analysis (*Análisis de ventas*); es un dato **del cliente**: cuenta las órdenes de **cualquier** vendedor (no muestra las órdenes ajenas, solo los totales). |

**Mire también (otros módulos):** Ninguno.

#### T14-05 — En el formulario de la visita (celular)

**Quién:** V1 · **Dónde:** celular, formulario de una visita a CLI-C / al cliente con una compra / al cliente sin compras

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Toque los chips **3 / 6 / 12 meses** | «Compra cada N días · última hace N días», «Not enough data» (*Sin datos suficientes*) o «Has not bought yet» (*No ha comprado todavía*) según el cliente y la ventana. |

**Mire también (otros módulos):** Los números coinciden con la web (T14-01).

#### T14-06 — En el informe del supervisor

**Quién:** S1 · **Dónde:** web, detalle de un informe de visitas, sección 3

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Mire la columna de frecuencia de compra | cada visita muestra la frecuencia del cliente en la ventana con que se pidió el informe (3/6/12). |

**Mire también (otros módulos):** Igual que T14-05.

#### T14-07 — (Opcional) Historial importado y alcance por vendedor

**Quién:** S1; un rol con `sales.analysis.view` pero sin `sales.viewall` · **Dónde:** web

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Mire «Where they come from» (*De dónde salen*) de un cliente con historial | — |
| 2 | Entre con el rol sin `sales.viewall` | — |
| Al final | Compare con lo esperado | «N en Teikem · M del historial» (el historial cuenta solo **antes** de la fecha de corte del análisis y nunca desde el primer pedido en Teikem de ese cliente); quien no tiene `sales.viewall` solo ve **sus clientes** y la pantalla lo avisa. |

**Mire también (otros módulos):** Ninguno.

### T15 — Bilingüe (requerimiento 15)

El detalle por pantalla está en la sección 4 (C-01 a C-06). Aquí van los recorridos.

#### T15-01 — El celular en inglés

**Quién:** V1 · **Dónde:** celular, Profile (*Perfil*) › idioma English

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Recorra: New order (*Nuevo pedido*) (Productos, Entrega, carrito con Partial confirmation (*Confirmar parcial*)), My orders (*Mis pedidos*) (Editar/Cambiar/Borrar), View PDF (*Ver PDF*), Visit route (*Ruta de visitas*) (Registrar visita, Fix times (*Corregir horas*)), Daily report (*Informe del día*) y el formulario de la visita | • todo en inglés con los nombres de la sección 0 (All, Order medium, Partial confirmation, My orders, Record visit (no GPS), Fix times, Daily report, Submit daily report…), sin textos en español ni claves sueltas (`SALES_ORDER.…`)<br>• los mensajes de error del servidor salen en inglés cuando el servidor tiene la traducción. |

**Mire también (otros módulos):** Al volver a español no hace falta reiniciar.

#### T15-02 — La web en inglés, sin reiniciar

**Quién:** S1 · **Dónde:** web, selector de idioma

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | En Visit reports (*Informes de visitas*), Purchase frequency (*Frecuencia de compra*), Pending authorization (*Pendientes de autorización*), Special prices (*Precios especiales*), New order (*Nueva orden*) y la ficha de una orden, cambie es → en y vuelva | cada pantalla cambia **sin reiniciar** ni perder lo escrito; el resumen narrativo del informe, el PDF del informe y el PDF de la orden salen en el idioma pedido. |

**Mire también (otros módulos):** La preferencia de idioma se recuerda al volver a entrar.

### T16 — Cada vendedor ve solo sus ventas (tanda 2)

**Manual:** [18 §32](manual/18-ordenes-de-venta.md). **Preparación:** V1 y V1b con pedidos propios; O1 que captura un pedido y lo asigna a V1; V1 que captura uno con vendedor V1b.

#### T16-01 — La lista del vendedor

**Quién:** V1 · **Dónde:** web, Sales (*Ventas*) › Sales orders (*Órdenes de venta*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Mire la lista, el total del panel y el filtro **Seller** (*Vendedor*) | — |
| 2 | Ordene | — |
| 3 | Exporte | — |
| Al final | Compare con lo esperado | solo sus órdenes; el filtro **Seller** sale **deshabilitado** con su nombre (al pasar el ratón: «Solo ves tus ventas: las que tú capturaste o de las que eres el vendedor.»); Exportar solo trae las suyas. |

**Mire también (otros módulos):** El panel Pulso › Ventas de V1 cuenta solo sus pedidos y su monto.

#### T16-02 — Abrir la orden de otro vendedor

**Quién:** V1 · **Dónde:** web, abrir una orden de V1b (por su número o dirección)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Intente abrirla | — |
| 2 | Pruebe su disponibilidad y la vista previa del correo | — |
| Al final | Compare con lo esperado | 404 «Orden de venta no encontrada.» (igual que una de otra compañía). |

**Mire también (otros módulos):** Ninguno.

#### T16-03 — Todo lo demás también se acota

**Quién:** V1 · **Dónde:** web, pestaña **Backorders**, búsqueda global (la paleta), Vistas, indicadores y gráficos de órdenes de venta

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Busque por el número de una orden de V1b | — |
| 2 | Mire Backorders | — |
| Al final | Compare con lo esperado | la paleta solo encuentra las órdenes de V1; Backorders solo las líneas de sus órdenes; las vistas, indicadores y gráficos solo cuentan sus filas. |

**Mire también (otros módulos):** **Pending authorization** (*Pendientes de autorización*) ya mostraba al vendedor solo las suyas.

#### T16-04 — Los otros roles ven todo

**Quién:** O1, S1, A1, ADM · **Dónde:** web, Sales orders (*Órdenes de venta*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Mire la lista y el filtro Vendedor | ven las órdenes de **todos**; el filtro **Seller** (*Vendedor*) deja escoger a cualquier vendedor (la lista sale del análisis de ventas: sin `sales.analysis.view` el filtro no sale). |

**Mire también (otros módulos):** A1 sigue recolectando las órdenes de todos los vendedores.

#### T16-05 — De quién es una orden

**Quién:** V1, V1b, O1 · **Dónde:** web

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | O1 captura un pedido y escoge como vendedor a V1 | — |
| 2 | V1 captura un pedido y pone como vendedor a V1b | — |
| 3 | O1 captura un borrador **sin** escoger vendedor | — |
| 4 | Mire quién ve cada uno | — |
| Al final | Compare con lo esperado | 1) V1 lo ve. 2) Lo ven **las dos** personas. 3) Es solo de quien lo capturó hasta que se solicita; una orden «No seller» (*Sin vendedor*) capturada por la oficina no es de ningún vendedor. |

**Mire también (otros módulos):** Ninguno.

### T17 — Calendario en todas las fechas (tanda 2)

**Manual:** [01](manual/01-plataforma-y-seguridad.md) (Fecha y hora) y `docs/auditoria-campos-de-fecha-2026-12-15.md`. **Regla:** todo campo de fecha lleva un **calendario como ícono** (no un botón con la palabra «Calendario») y tocar el campo **vacío** lo abre; además se puede escribir.

#### T17-01 — «Fecha requerida» en el celular

**Quién:** V1 · **Dónde:** celular, New order (*Nuevo pedido*) › paso **Delivery** (*Entrega*) › **Required date (optional)** (*Fecha requerida (opcional)*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Toque el campo vacío | — |
| 2 | Escoja un día | — |
| 3 | Bórrelo y escriba `2026-12-20` | — |
| 4 | Toque el ícono del calendario | — |
| Al final | Compare con lo esperado | el campo vacío abre el calendario del teléfono; el día escogido se escribe en el campo; también se puede escribir «Año-mes-día»; el calendario es un **ícono** dentro o junto al campo. |

**Mire también (otros módulos):** La fecha llega a la orden y sale en el PDF como «fecha requerida».

#### T17-02 — Fechas del informe y de las visitas

**Quién:** V1 · **Dónde:** celular, Daily report (*Informe del día*) › «Report day» (*Día del informe*); formulario › «Follow-up date» (*Fecha de seguimiento*); Fix times (*Corregir horas*) › «Visit date» (*Fecha de la visita*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | En cada uno, toque el campo vacío, el ícono de calendario y escriba la fecha | — |
| 2 | En las horas, toque el ícono del reloj y escriba `0930` | — |
| Al final | Compare con lo esperado | todos abren su calendario o reloj, se pueden escribir y validan: la fecha mal escrita da «Escribe la fecha como AAAA-MM-DD o escógela en el calendario.»; el seguimiento solo desde el día de la visita hasta un año después. |

**Mire también (otros módulos):** Ninguno.

#### T17-03 — Fechas y horas en la web

**Quién:** S1 · **Dónde:** web, Special prices (*Precios especiales*) (Desde y Hasta), filtros de Visit reports (*Informes de visitas*) y de Frecuencia, y un campo con fecha y hora

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | En cada campo, toque vacío, use el ícono del calendario y escriba | — |
| 2 | En un campo con hora, escriba `0930` y, con hora de 12, use AM/PM | — |
| Al final | Compare con lo esperado | • el calendario abre con el ícono o tocando vacío<br>• al completar la fecha el cursor pasa a la **hora**, que se escribe solo con números (`0930` → `09:30`)<br>• una hora pegada (`9:30 pm`) se acomoda al formato<br>• si no se entiende, se rechaza<br>• el ícono del reloj abre el selector de hora. |

**Mire también (otros módulos):** La fecha queda con el formato de la compañía.

#### T17-04 — (Opcional) Portal del cliente y aparato de almacén

**Quién:** ADM o quien tenga acceso · **Dónde:** portal del cliente en el teléfono (nuevo envío, filtros, avisos) y aparato de almacén (vencimiento del lote al recibir y «Otra posición» del conteo)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Toque el campo de fecha vacío o el botón con el ícono | • portal: calendario con **Today** (*Hoy*), **Clear date** (*Quitar fecha*) y **Cancel** (*Cancelar*)<br>• aparato de almacén: se sigue escribiendo con el teclado o el lector y, al lado, el botón con el ícono abre el calendario<br>• el día queda escrito con el formato de la compañía. |

**Mire también (otros módulos):** Ninguno.

> LUIS: este caso es opcional; hace falta alguien con acceso al portal del cliente y a un aparato de almacén.

---

## 3. Casos de punta a punta

> Se hacen en orden, con el **mismo juego de datos**: un día completo de V1 en la calle, de la visita a la factura. Anote el inventario de PROD-A1, PROD-A2 y PROD-PAQ6 (Disponible y Reservado) al empezar y después de cada pedido.

#### E2E-01 — Mañana: el vendedor sale a la ruta

**Quién:** V1 · **Dónde:** celular

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Con el APK nuevo, pulse **Update data** (*Actualizar datos*) | — |
| 2 | Entre a **Visit route** (*Ruta de visitas*), pulse **Start workday** (*Iniciar jornada*) (Follow me (*Persígueme*)) y aceptar el aviso de privacidad | — |
| 3 | Pulse **I arrived at a customer** (*Llegué a un cliente*) (CLI-A) | — |
| 4 | En CLI-B: pulse **Record visit (no GPS)** (*Registrar visita (sin GPS)*) y escoja «Hace 15 min» y «I'm still here» (*Sigo aquí*) | — |
| 5 | Pulse **Mark departure** (*Marcar salida*) en CLI-B | — |
| Al final | Compare con lo esperado | jornada abierta; visita a CLI-A con GPS (Origen Manual), visita a CLI-B **No tracking** (*Sin rastreo*); duraciones medidas al marcar salida. |

**Mire también (otros módulos):** En la web (S1, Seller route (*Ruta del vendedor*)) la jornada del día muestra ambas visitas; la de CLI-B sin mapa.

#### E2E-02 — En CLI-A: pedido con foto, Todos, precio ajustado y medio

**Quién:** V1 · **Dónde:** celular, New order (*Nuevo pedido*) (con la visita a CLI-A abierta)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Paso Productos: con **All** (*Todos*) activo, vea las fotos y amplíe la de PROD-A1 | — |
| 2 | Agregue 10 de PROD-A1 y baje su precio a 9.00 (mínimo 8.00) | — |
| 3 | Agregue la oferta del día | — |
| 4 | Agregue 12 de PROD-PAQ6 (de 6 en 6) | — |
| 5 | Pulse **Partial confirmation** (*Confirmar parcial*) y deje 4 de PROD-A1 por confirmar | — |
| 6 | Paso Entrega: en «Order medium» (*Medio del pedido*) escoja «In-person visit» (*Visita presencial*) | — |
| 7 | Pulse **Send order** (*Enviar pedido*) | — |
| Al final | Compare con lo esperado | etiquetas de tipo de precio (Precio especial, Oferta, Precio regular); «Adjusted price» (*Precio ajustado*) en PROD-A1; «Paquete de 6» en PROD-PAQ6; «Confirmado: 6» y «Por confirmar: $…»; el pedido se envía. |

**Mire también (otros módulos):**
- **Inventory** (*Inventario*): PROD-A1 Reservado +6 (no 10); PROD-PAQ6 Reservado +12; la oferta reserva lo suyo.
- **Total**: con 9.00 × 6 + oferta + paquete, sin IVU/total de lo por confirmar.
- **Visit** (*Visita*): el pedido queda ligado a la visita de CLI-A (visita «con venta»).

#### E2E-03 — Compartir el PDF y un cambio

**Quién:** V1 · **Dónde:** celular, My orders (*Mis pedidos*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Abra el pedido de E2E-02 y pulse **Share PDF** (*Compartir PDF*) para mandarlo a un destino propio | — |
| 2 | Pulse **Change** (*Cambiar*) en el pedido: baje PROD-PAQ6 a 6 (un paquete) con **−**, escriba quién lo pidió, «By phone» (*Por teléfono*) y el motivo, y pulse **Save changes** (*Guardar cambios*) | — |
| 3 | Vuelva a abrir **View PDF** (*Ver PDF*) | — |
| Al final | Compare con lo esperado | el PDF 1 trae lo enviado con tipo de precio, medio, términos y totales; tras el cambio, el PDF 2 trae 6 de PROD-PAQ6 y los totales nuevos. |

**Mire también (otros módulos):**
- **Inventory** (*Inventario*): PROD-PAQ6 Reservado baja 6.
- **Web:** modificación en el historial de la orden.

#### E2E-04 — Segundo pedido con término distinto y un pedido por teléfono

**Quién:** V2 (celular o web), V1 (celular) · **Dónde:** celular/web

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | V2 toma un pedido de CLI-A con **Crédito 60 días** y el motivo | — |
| 2 | V1 toma por teléfono un pedido de CLI-C con medio «Phone call» (*Llamada telefónica*) **sin** visita a CLI-C | — |
| 3 | V1 cierra la jornada: pulse **End workday** (*Terminar jornada*) | — |
| Al final | Compare con lo esperado | el de V2 queda pendiente del cambio de término; el de V1 se envía normal. |

**Mire también (otros módulos):** S1 y O1 reciben el aviso «Orden OV-… : cambio de término de pago por aprobar».

#### E2E-05 — Tarde: el informe del día

**Quién:** V1 · **Dónde:** celular, Daily report (*Informe del día*)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Mire que las visitas y pedidos están | — |
| 2 | Conteste cada visita: CLI-A «Tomé orden» ya marcada, CLI-B sin pedido (razón «Evalúa la oferta», seguimiento con fecha, inventario, competencia), una visita con cobro de `250.00` | — |
| 3 | Confirme que la frecuencia de compra sale en cada formulario | — |
| 4 | Si una visita quedó pendiente, pulse **Someter** → hoja → **Go to the first one** (*Ir a la primera*) → completar la visita | — |
| 5 | Llene el **End of day** (*Cierre del día*) | — |
| 6 | Pulse **Submit daily report** (*Someter informe del día*) | — |
| Al final | Compare con lo esperado | «Informe sometido. Se le avisó a tu supervisor.»; **View PDF** (*Ver PDF*) del informe. |

**Mire también (otros módulos):** S1 recibe el aviso del informe sometido.

#### E2E-06 — Supervisor, almacén, facturación y análisis

**Quién:** S1, A1, O1 · **Dónde:** web

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | **S1 — Visit reports** (*Informes de visitas*): abra el informe de V1; compruebe el resumen (ventas por término de pago, cobros, barreras, oportunidades de seguimiento), las órdenes del día, las visitas con duración y la frecuencia de compra; pulse **Download PDF** (*Descargar PDF*) y **Export to Excel** (*Exportar a Excel*) | — |
| 2 | **S1 — Pending authorization** (*Pendientes de autorización*): pulse **Authorize** (*Autorizar*) en el cambio de término de la orden de V2 (comentario «OK») | — |
| 3 | **A1 — Picking & packing** (*Recolección y empaque*): recolecte y despache. Compruebe que de la orden parcial **solo** salen las 6 de PROD-A1 (no las 4 por confirmar) y que la orden de V2 aparece **solo después** de aprobada | — |
| 4 | **O1 — Billing** (*Facturación*) **/ Process deliveries** (*Procesar entregas*): facture lo despachado. La factura lleva solo lo confirmado, con 9.00 en PROD-A1 y el término aprobado; el cobro recogido de 250.00 se registra según el flujo de cobros de la compañía | — |
| 5 | **V1 (celular):** en **My orders** (*Mis pedidos*), pulse **Confirm** (*Confirmar*) en las 4 por confirmar que quedaban (o descártelas con motivo) y vea que nace una **adición** (porque ya se recolectó algo) | — |
| 6 | **S1 — Sales analysis** (*Análisis de ventas*): abra **Purchase frequency** (*Frecuencia de compra*) (ventana 6) y **Seller route** (*Ruta del vendedor*) del día | — |
| Al final | Compare con lo esperado | informe, factura y análisis cuadran entre sí. |

**Mire también (otros módulos) (cuadre final):**
- Ventas del resumen del informe = suma de los pedidos del día confirmados (sin lo por confirmar).
- Inventario: Reservado cuadra con lo pedido menos lo despachado menos lo cancelado; lo despachado bajó la existencia.
- Factura = lo despachado confirmado, con precios ajustados y término aprobado.
- Purchase frequency (*Frecuencia de compra*) de CLI-A y CLI-C: «Last purchase» (*Última compra*) = hoy, una compra más.
- Seller route (*Ruta del vendedor*): visitas con venta (CLI-A) y sin venta (CLI-B) y duraciones; la visita sin rastreo no suma km.

---

## 4. Permisos y roles, idiomas, tema, 360 px y fechas

### 4.1 Matriz de permisos por rol

Marque con **OK** si el resultado coincide con lo esperado. Los «sí» y «no» salen de las plantillas de rol; si un permiso se agregó a mano a una cuenta, el resultado cambia.

#### M-01 — Qué ve y qué puede cada rol (web)


| Acción | V1 vendedor | V2 (+ cambiar término) | S1 supervisor | O1 oficina | A1 almacén | ADM |
|---|---|---|---|---|---|---|
| Ver todas las órdenes de venta (`sales.viewall`) | no, solo las suyas | no | sí | sí | sí | sí |
| Pendientes de autorización: ver la cola | solo las suyas | solo las suyas | sí | sí | n/a | sí |
| Autorizar o Rechazar cambio de término (`sales.payment.approve`) | no | no | sí | sí | no | sí |
| Cambiar el término de pago de una orden (`sales.payment.loosen`) | no (campo fijo) | sí, con motivo (queda pendiente) | sí (no pide nada) | no | no | sí |
| Pestaña Análisis de ventas (`sales.analysis.view`) | no | no | sí | sí | no | sí |
| Pestaña Informes de visitas y Reabrir (`sales.visitreport.review`) | no | no | sí | sí | no | sí |
| Pestaña Frecuencia de compra | no | no | sí | sí | no | sí |
| Panel Frecuencia de compra en la ficha del cliente (`sales.view` o análisis) | sí | sí | sí | sí | sí | sí |
| Configurar Precios especiales y el mínimo (`sales.pricelist`) | no | no | sí | no | no | sí |
| Precio de línea libre sin tope hacia arriba (`sales.price`) | no (solo bajar hasta el mínimo) | no | no | no | no | sí |
| Modificar una orden ya solicitada (`sales.modify`) | no | no | sí | sí | no | sí |
| Confirmar/Descartar lo por confirmar | solo de sus pedidos | solo de sus pedidos | sí (`sales.modify`) | sí (`sales.modify`) | no | sí |
| Marcar «Se vende solo por paquete» en un producto (`inventory.manage`) | no | no | no | no | sí | sí |
| Recolectar y despachar órdenes de todos | no | no | no | no | sí | sí |

#### M-02 — Qué ve y qué puede cada rol (celular)


| Acción | V1 | V2 | S1 | O1 | A1 | ADM |
|---|---|---|---|---|---|---|
| Nuevo pedido y Mis pedidos (`sales.create`, `sales.view`) | sí | sí | sí | sí | no | sí |
| Ruta de visitas, Informe del día, Registrar visita (sin GPS) (`sales.fieldtrack`) | sí | sí | sí | sí | no | sí |
| Editar/Cambiar/Borrar **solo mis** pedidos no recolectados | sí | sí | sí | sí | n/a | sí |
| Ver PDF / Compartir PDF de una orden (`sales.view`) | sí | sí | sí | sí | n/a | sí |

#### M-03 — Mis pedidos solo muestra lo mío

**Quién:** V1 y V1b

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Cree un pedido con cada uno y mire My orders (*Mis pedidos*) de ambos | cada quien ve únicamente los que **capturó**; el de otra persona nunca aparece (no hay botón para tocarlo). |

#### M-04 — Sin permiso no hay botón

**Quién:** V1

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Recorra la web de V1 y compruebe que **no salen** Sales analysis (*Análisis de ventas*) (Visit reports (*Informes de visitas*), Frecuencia), Special prices (*Precios especiales*) con ajuste, Autorizar/Rechazar | • el menú y las pestañas esconden lo que no tiene<br>• si se entra por la dirección, la pantalla dice «No tienes permiso para …» (por ejemplo «No tienes permiso para ver el Análisis de ventas.» o «No tienes permiso para revisar los informes de visitas (Revisar informes de visitas).»). |

#### M-05 — Módulo apagado

**Quién:** ADM

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Apague el módulo Sales orders (*Órdenes de venta*) para la compañía de prueba y entre con V1 | no hay pedidos ni informe; al volver a encenderlo todo vuelve. (Restaurar el módulo al terminar.) |

#### M-06 — La plantilla Ventas no cambió permisos ajenos

**Quién:** ADM

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | En **Roles & users** (*Roles y usuarios*) mire el rol Ventas y otro rol propio de vendedores creado antes del 2026-12-15 | el rol llamado `Sales` no tiene `sales.viewall`; un rol propio de vendedores con otro nombre **sí** lo recibió (se lo quita el administrador si debe ver solo lo suyo). |

#### M-07 — Permiso nuevo y roles ya clonados

**Quién:** ADM

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Compruebe que `sales.visitreport.review` está en el rol de S1, O1 y ADM y **no** en V1, y que «Revisar informes de visitas» y «Ver las ventas de todos los vendedores» existen en Roles & users (*Roles y usuarios*) | coincide. |

#### M-08 — Avisos solo a quien corresponde

**Quién:** V1, S1, O1, V2

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Someta el informe (V1) y pida un término distinto (V2) | — |
| 2 | Mire la campana de cada cuenta | — |
| Al final | Compare con lo esperado | el informe sometido llega a S1 y O1 pero no a V1; el término por aprobar llega a S1 y O1 pero no a V1/V2 como aviso de «por aprobar»; V2 recibe solo la decisión (aprobado/rechazado/caducado). |

### 4.2 Checklist por pantalla nueva: idioma, tema, 360 px, sin scroll horizontal

Para **cada fila** hacer lo mismo: (a) español y (b) inglés (sin reiniciar); (c) tema claro y (d) tema oscuro (textos legibles, nada con color fijo que se pierda); (e) a **360 px** de ancho (celular o ventana de la web estrechada) **sin scroll horizontal**, sin texto cortado y con los botones tocables; (f) las filas de listas y tablas con altura normal (no estiradas), (g) los textos de error y de ayuda completos.

#### C-01 — Pantallas del celular (tanda 1 y 2)

Marque ES/EN, claro/oscuro y 360 px en cada una:

| Pantalla | ES | EN | Claro | Oscuro | 360 px sin scroll horiz. |
|---|---|---|---|---|---|
| Nuevo pedido › Productos (Todos, fotos, ampliar foto, tipo de precio, paquete) | | | | | |
| Nuevo pedido › Productos (precio ajustado y mínimo) | | | | | |
| Nuevo pedido › Entrega (Medio del pedido, Fecha requerida) | | | | | |
| Carrito (Confirmar parcial, Por confirmar) | | | | | |
| Mis pedidos (botones, chips de pendiente, por confirmar) | | | | | |
| Cambiar el pedido (hoja) y confirmaciones de Borrar | | | | | |
| Detalle de la orden (Ver PDF, Compartir PDF, bloque Por confirmar) | | | | | |

#### C-02 — Pantallas del celular (ruta e informe)


| Pantalla | ES | EN | Claro | Oscuro | 360 px |
|---|---|---|---|---|---|
| Ruta de visitas (Registrar visita (sin GPS), visitas sin rastreo, duración) | | | | | |
| Registrar visita (hoja) | | | | | |
| Corregir fecha y horas (hoja) | | | | | |
| Informe del día (conteos, visitas, pedidos, cierre, Someter) | | | | | |
| Hoja «Quedan visitas por completar» | | | | | |
| Formulario de una visita (frecuencia, preguntas, inventario, competencia) | | | | | |
| Informe sometido (solo lectura) y sin conexión | | | | | |

#### C-03 — Pantallas de la web (ventas)


| Pantalla | ES | EN | Claro | Oscuro | 360 px |
|---|---|---|---|---|---|
| Nueva orden › Productos (Todos, fotos, paquete, precio mínimo) | | | | | |
| Nueva orden › Cliente/Entrega (término distinto, Medio del pedido) | | | | | |
| Carrito y resumen con Confirmar parcial | | | | | |
| Lista de Órdenes de venta (distintivos, filtros, filtro Vendedor) | | | | | |
| Ficha de la orden (Por confirmar, Medio del pedido, chip de término) | | | | | |
| Pendientes de autorización (Término de pago) | | | | | |
| Ficha del cliente › Precios especiales (ajuste y mínimo) | | | | | |
| Ficha del cliente › Frecuencia de compra | | | | | |
| Productos e inventario › Editar producto (Se vende solo por paquete) | | | | | |

#### C-04 — Pantallas de la web (análisis)


| Pantalla | ES | EN | Claro | Oscuro | 360 px |
|---|---|---|---|---|---|
| Análisis de ventas › Informes de visitas (lista) | | | | | |
| Informe de visitas (detalle, Reabrir) | | | | | |
| Análisis de ventas › Frecuencia de compra | | | | | |
| Análisis de ventas › Ruta del vendedor (duración, Con venta/Sin venta, jornada «Sin rastreo») | | | | | |

#### C-05 — Los PDF y los exportes

**Quién:** V1, S1

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Abra el PDF de la orden y el PDF del informe en español y en inglés | — |
| 2 | Descargue los tres formatos (CSV, PDF, Excel) de Visit reports (*Informes de visitas*) y Purchase frequency (*Frecuencia de compra*) | — |
| Al final | Compare con lo esperado | etiquetas en el idioma pedido, textos sin cortar, acentos y «ñ» correctos, página X de Y. |

#### C-06 — Fechas con calendario ícono

**Quién:** V1, S1

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | En cada pantalla de C-01 a C-04 que tenga una fecha o una hora, compruebe que hay un ícono de calendario/reloj (no un botón con la palabra «Calendar» (*Calendario*)), que tocar el campo **vacío** lo abre, que se puede escribir y que el formato es el de la compañía | cumple en todas; las excepciones se anotan como hallazgo. |

---

## 5. Casos negativos y de borde

> Cada caso dice qué se hace y qué **no** debe pasar. Cuando hay mensaje, es el exacto.

#### N-01 — Paquete incompleto: 2 de 6

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | En la web y en el celular, pida 2 de PROD-PAQ6 y trate de avanzar y de enviar | • aviso rojo «La cantidad de {SKU} debe ser múltiplo de 6 (paquete de 6 unidades). Por ejemplo: 6, 12, 18.»<br>• **Siguiente y Enviar bloqueados**. Con un pedido sin conexión que se cuele, al subirlo llega como problema del pedido (400): se abre, se corrige la cantidad y se envía de nuevo. |

#### N-02 — Precio bajo el mínimo (y por encima de la lista)

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Con V1 y CLI-A, ponga PROD-A1 a 7.99 y a 10.01 | • 7.99 → «El precio de {SKU} no puede ser menor que el mínimo permitido para este cliente ($8.00).»<br>• 10.01 → «El precio de {SKU} solo se puede bajar: no puede pasar del precio de lista ($10.00).»<br>• Siguiente bloqueado en ambos. El **precio exacto del mínimo (8.00) sí se acepta**. |

#### N-03 — Borrar un pedido ya recolectado

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | A1 recolecta un pedido de V1 | — |
| 2 | V1 intenta borrarlo desde la app (con la lista sin actualizar) | — |
| Al final | Compare con lo esperado | • si la lista aún mostraba el botón, el servidor responde 422 «El pedido ya se recolectó en el almacén: ya no lo puede cambiar ni borrar. Si hace falta un cambio, pídaselo a la oficina de ventas.»<br>• facturado: «El pedido ya está facturado: ya no lo puede cambiar ni borrar. Si hace falta un cambio, pídaselo a la oficina de ventas.»<br>• cancelado: «El pedido está cancelado: ya no se puede cambiar ni borrar.» |

#### N-04 — Borrador esperando autorización por vencido

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Con un cliente con facturas vencidas, envíe un pedido que queda «Pending authorization» (*Pendiente de autorización*) y ábralo en My orders (*Mis pedidos*) | solo **Delete** (*Borrar*) (no Editar): borrar retira la solicitud y descarta el borrador; si se intenta cambiar: 409 «La orden espera autorización por facturas vencidas: retire la solicitud para editarla o solicitarla.» |

#### N-05 — Someter el informe con visitas pendientes

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Deje una visita sin contestar y someta | hoja «Visits still to complete» (*Quedan visitas por completar*) con **Go to the first one** (*Ir a la primera*); el informe sigue en Borrador. Un día sin visitas ni pedidos: «Este día no tiene visitas ni pedidos: no hay nada que someter.» (400). |

#### N-06 — Visita nueva después de someter

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Someta el día | — |
| 2 | Luego registrar otra visita ese mismo día con **Add visit** (*Agregar visita*) | — |
| Al final | Compare con lo esperado | se permite registrar la visita y sale como **pendiente** en el informe; pero el informe ya sometido es de solo lectura: cambiar un formulario o corregir horas da 409 «El informe de este día ya se sometió: pide al supervisor que lo reabra para cambiarlo.» |

#### N-07 — Volver a someter un día ya sometido

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | (equipo técnico por el API) someta dos veces el mismo día | 409 «El informe de este día ya está sometido.» |

#### N-08 — Visita sin señal en el informe

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | En el formulario de una visita, ponga el celular en modo avión, marque algo y trate de salir de la pantalla | • el indicador dice «Offline: it will be saved when the signal returns» (*Sin conexión: se guardará al volver la señal*)<br>• al salir sale «Lo último que marcaste en esta visita todavía no se guardó. Si sales ahora, se pierde.» con **Stay** (*Quedarme*) y **Leave without saving** (*Salir sin guardar*)<br>• quedándose y volviendo la señal, se guarda solo (reintenta cada 10 segundos). Abrir el informe, agregar visitas, someter y el PDF **sin señal**: «Sin señal: el informe se arma en el servidor. Inténtalo cuando tengas conexión.» |

#### N-09 — Reabrir un informe que no está sometido

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | (equipo técnico) reabra un informe en Borrador | 409 «Solo se reabre un informe sometido.»; en la web el botón **Reopen** (*Reabrir*) no sale. |

#### N-10 — Borrar una visita con pedido

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | En el formulario de una visita con pedido, pulse **Delete visit** (*Borrar visita*) | pide «¿Borrar esta visita?»; al confirmar, 409 «La visita tiene pedidos ligados: no se puede eliminar.» Una visita sin pedido **sí** se borra (el registro queda inactivo, no se borra de la base). |

#### N-11 — Validaciones del formulario de la visita

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Pruebe monto cobrado `-5` o `1000000` | — |
| 2 | Fecha de seguimiento anterior al día de la visita y más de un año después | — |
| 3 | Inventario `100000` | — |
| 4 | La misma categoría dos veces (por el API) | — |
| Al final | Compare con lo esperado | • «El monto cobrado debe ser mayor o igual a 0 y menor de 1,000,000.»<br>• «La fecha de seguimiento no puede ser anterior al día de la visita.»<br>• «La fecha de seguimiento puede ser a lo sumo un año después de la visita.»<br>• «La cantidad del inventario debe ser un número entero entre 0 y 99999.»<br>• «Cada categoría del inventario va una sola vez.»<br>• el error del servidor sale **bajo su pregunta**. |

#### N-12 — Confirmar o descartar más de lo que queda

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | En un pedido con 4 por confirmar, confirme 5 | — |
| 2 | Confirme 0 | — |
| 3 | Confirme con 4 decimales | — |
| Al final | Compare con lo esperado | «Solo quedan 4 por confirmar.»; «Indique una cantidad mayor que cero.»; «La cantidad admite como máximo 3 decimales.»; si otra persona ya lo resolvió: 409 «La línea {N} ({SKU}) no tiene nada por confirmar.» |

#### N-13 — Cancelar una orden con algo por confirmar

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Cancele una orden con líneas por confirmar | — |
| 2 | Luego intentar confirmar | — |
| Al final | Compare con lo esperado | la cancelación libera lo reservado; confirmar o descartar da 422 «La orden está cancelada: lo que estaba por confirmar ya no se confirma ni se descarta.» |

#### N-14 — Cerrar con faltante una línea con algo por confirmar

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | O1, en una línea con parte por confirmar, pulse **Close with shortage** (*Cerrar con faltante*) | 422 «{SKU} tiene {N} por confirmar: confírmelo o descártelo antes de cerrar la línea.» |

#### N-15 — Confirmar parcial con un cliente sin crédito

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Confirme lo por confirmar de una orden cuyo cliente ya no tiene crédito disponible | 422 por crédito, salvo que quien confirma tenga `orders.credit_override`. |

#### N-16 — Aprobar sin permiso o sin motivo

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | V2 intenta aprobar su propia solicitud (por el API o abriendo la cola) | — |
| 2 | S1 rechaza sin motivo | — |
| 3 | Apruebe una solicitud ya resuelta | — |
| Al final | Compare con lo esperado | 403 `Falta el permiso 'sales.payment.approve'.`; 400 «Escriba el motivo del rechazo.»; 409 «La solicitud de autorización ya no está pendiente.» |

#### N-17 — Término de pago y vencido a la vez

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | CLI con facturas vencidas | — |
| 2 | V2 pide un término distinto y solicita | — |
| Al final | Compare con lo esperado | pueden existir **las dos** solicitudes en la cola (tipo Vencido y tipo Término de pago); aprobar la del vencido no aprueba la del término; la del término se pide a nombre del vendedor. |

#### N-18 — Modificar una orden con término pendiente

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | O1 modifica la orden pendiente cambiando otra vez el término, luego lo vuelve al del cliente | si cambia el término otra vez la solicitud se **reemplaza**; si vuelve al del cliente, se **retira**. |

#### N-19 — Corregir horas: fuera de rango

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | En **Fix times** (*Corregir horas*), pruebe una salida anterior a la llegada, una llegada futura, más de 24 horas, ambas horas vacías (por el API) y la visita de otro vendedor | los avisos de T12-03; «Indica la nueva hora de llegada o de salida de la visita.» (400, sin ninguna de las dos); V1b no puede corregir las visitas de V1 (404/400 «La visita indicada no es de este cliente o no es tuya.» cuando se manda con un pedido). |

#### N-20 — Registrar visita sin GPS con llegada de más de 24 horas

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | (equipo técnico por el API) llegada de hace 25 horas | 400 «La hora de llegada de una visita sin rastreo puede ser de hasta 24 horas atrás.» (la app solo ofrece Ahora o hace 15, 30 o 60 minutos). |

#### N-21 — Frecuencia con otra ventana o con muchos clientes

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | (equipo técnico por el API) ventana de 5 meses | — |
| 2 | Más de 500 clientes | — |
| 3 | Ninguno | — |
| Al final | Compare con lo esperado | 400 «La ventana de la frecuencia de compra debe ser de 3, 6 o 12 meses.»; «Se pueden consultar hasta 500 clientes a la vez.»; «Indica al menos un cliente.» |

#### N-22 — Un cliente sin compras y uno con una sola

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Mire el cliente sin compras y el de una compra en celular y web | sin compras «Has not bought yet» (*No ha comprado todavía*) en el celular y no sale en la lista de la web (solo salen clientes con alguna compra); con una compra «Not enough data» (*Sin datos suficientes*). |

#### N-23 — Orden vieja con piezas sueltas de un producto que ahora es por paquete

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Tenga una orden anterior con 4 piezas de PROD-PAQ6 (se pide antes de marcar la casilla, o ya existente) | — |
| 2 | Ábrala, mire el PDF | — |
| 3 | Luego tratar de cambiar su cantidad | — |
| Al final | Compare con lo esperado | no se bloquea mientras no se cambie la cantidad; al cambiarla (o agregar el producto) exige un múltiplo del paquete. |

#### N-24 — Producto sin foto en el PDF y orden sin entrega

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Tenga una orden con un producto sin foto y una orden de recogido en almacén | — |
| 2 | Abra el PDF | — |
| Al final | Compare con lo esperado | no se rompe el documento; sale «Recoge en el almacén:» con el almacén; lo no dicho sale «—». |

#### N-25 — Dos personas, el mismo informe

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Abra el mismo informe del día de V1 en dos teléfonos y guarde distintos valores en la misma visita | gana el último guardado (el formulario reemplaza todo); ningún error raro ni informe duplicado. Anotar lo que ocurra como observación. |

#### N-26 — Sin permiso de ubicación

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Niegue el permiso de ubicación y toque **Start workday** (*Iniciar jornada*) | — |
| 2 | Luego pulsar **Record visit (no GPS)** (*Registrar visita (sin GPS)*) | — |
| Al final | Compare con lo esperado | la jornada con rastreo dice «Sin permiso de ubicación no se puede registrar la jornada. Actívelo en los ajustes del teléfono.»; **Record visit (no GPS)** **sí** funciona sin pedir ubicación. |

#### N-27 — Se acaba el inventario al confirmar o cambiar

| Paso | Qué hace usted | Qué debe ver |
|---|---|---|
| 1 | Deje PROD-A2 con 1 de disponible | — |
| 2 | V1 sube la cantidad de un pedido propio a 5 con **Change** (*Cambiar*) | — |
| 3 | V1 confirma lo por confirmar de otro pedido | — |
| Al final | Compare con lo esperado | • sale el mensaje del servidor «No alcanza el inventario de {SKU}: pedido {n}, disponible {n}, faltante {n}.» (o el equivalente al subir cantidades) y el botón **Leave what is missing on backorder** (*Dejar lo que falte en backorder*) / «Si no alcanza el inventario, dejar en backorder lo que falte»<br>• con la casilla, lo que falta queda en **Backorders**<br>• sin ella, nada cambia. |

---


---

## 6. Hoja de resultados y plantilla de hallazgos

### 6.1 Datos de la corrida

| Campo | Valor |
|---|---|
| Fecha de la corrida | |
| Ambiente (TEST) y versión del web | |
| Versión y código del APK | |
| Quién prueba (nombre y rol) | |
| Dispositivo y versión de Android | |

### 6.2 Hoja de resultados (copiar a una hoja de cálculo)

Llene **Resultado** con `OK` o `FALLA` (o `NO PROBADO`), una **Observación** corta y **Quién** lo probó. Cada FALLA lleva su hallazgo (6.3).

| Caso | Descripción | Resultado (OK / FALLA / NO PROBADO) | Observación | Quién |
|---|---|---|---|---|
| T1-01 | El informe del día llega lleno | | | |
| T1-02 | Contestar una visita tocando, sin escribir | | | |
| T1-03 | «Igual que la última vez» | | | |
| T1-04 | Visita con pedido: «Tomé orden» solo y sin razón de no orden | | | |
| T1-05 | Cobro recogido | | | |
| T1-06 | Visitas pendientes impiden someter | | | |
| T1-07 | Someter el día | | | |
| T1-08 | La lista del supervisor | | | |
| T1-09 | El detalle: resumen, órdenes del día, visitas y seguimiento | | | |
| T1-10 | Reabrir un informe | | | |
| T1-11 | El PDF del informe en el celular | | | |
| T1-12 | Cierre del día | | | |
| T2-01 | El vendedor pide un término distinto y la orden sigue su curso | | | |
| T2-02 | El vendedor sin el permiso no puede cambiar el término | | | |
| T2-03 | La cola de autorizaciones | | | |
| T2-04 | Aprobar | | | |
| T2-05 | Rechazar | | | |
| T2-06 | Qué bloquea mientras está pendiente | | | |
| T2-07 | Retirar la solicitud | | | |
| T2-08 | Desde el celular | | | |
| T2-09 | (Opcional) Caducidad | | | |
| T3-01 | La foto en cada fila y su ampliación | | | |
| T3-02 | Producto sin foto | | | |
| T3-03 | Foto de la oferta y del kit | | | |
| T3-04 | En la web | | | |
| T4-01 | En el celular | | | |
| T4-02 | Filtrar por una marca y volver | | | |
| T4-03 | En la web | | | |
| T4-04 | Pedir productos de dos marcas desde «Todos» | | | |
| T5-01 | Registrar una visita sin encender el GPS | | | |
| T5-02 | Marcar la salida y la duración | | | |
| T5-03 | Con una jornada abierta | | | |
| T5-04 | Llegada con «Ya salí (ahora)» | | | |
| T5-05 | La visita sin GPS entra al informe del día | | | |
| T6-01 | La casilla en el producto | | | |
| T6-02 | Pedir de 6 en 6 en la web | | | |
| T6-03 | Pedir de 6 en 6 en el celular | | | |
| T6-04 | Desde una cantidad suelta | | | |
| T6-05 | Reserva en unidades, no en paquetes | | | |
| T6-06 | Un producto con empaque pero sin la casilla | | | |
| T6-07 | Modificar una orden ya solicitada | | | |
| T6-08 | (Opcional) Importar la casilla | | | |
| T7-01 | Configurar el ajuste y el mínimo | | | |
| T7-02 | El vendedor baja el precio hasta el mínimo | | | |
| T7-03 | Por debajo del mínimo | | | |
| T7-04 | No se puede subir del precio de lista | | | |
| T7-05 | Un producto sin la combinación | | | |
| T7-06 | Quien tiene `sales.price` también respeta el mínimo | | | |
| T7-07 | En el celular, con y sin conexión | | | |
| T7-08 | Cambiar de cliente un borrador con precio ajustado | | | |
| T7-09 | El mínimo también vale en modificaciones y desde Precios y ofertas | | | |
| T8-01 | Las etiquetas coinciden con la web | | | |
| T8-02 | Cambiar de cliente cambia las etiquetas | | | |
| T8-03 | Sin conexión | | | |
| T9-01 | Armar un pedido parcial en la web | | | |
| T9-02 | Enviar y qué se procesa | | | |
| T9-03 | La ficha de la orden | | | |
| T9-04 | Confirmar una parte (la orden aún no se recolecta) | | | |
| T9-05 | Confirmar cuando ya se recolectó algo | | | |
| T9-06 | Descartar | | | |
| T9-07 | El estatus de la orden mientras queda algo por confirmar | | | |
| T9-08 | Celular: armar y resolver | | | |
| T9-09 | Validaciones al armar | | | |
| T10-01 | Qué botones salen | | | |
| T10-02 | Borrar un borrador | | | |
| T10-03 | Borrar un pedido solicitado (se cancela) | | | |
| T10-04 | Cambiar un pedido solicitado | | | |
| T10-05 | Cambio que necesita aprobación | | | |
| T10-06 | Pedido ya recolectado | | | |
| T10-07 | Un pedido que no es mío | | | |
| T10-08 | Sin señal | | | |
| T10-09 | (Con dos personas) El almacén recolecta mientras se edita | | | |
| T10-10 | Paquete en el cambio | | | |
| T11-01 | En el celular | | | |
| T11-02 | En la web | | | |
| T11-03 | Se conserva en adiciones y modificaciones | | | |
| T11-04 | Un pedido por teléfono sin visita en el informe del día | | | |
| T11-05 | Pedido sin conexión y orden vieja | | | |
| T12-01 | Duración medida | | | |
| T12-02 | Duración estimada | | | |
| T12-03 | Corregir horas | | | |
| T12-04 | Las tarjetas y el detalle en la web | | | |
| T12-05 | El pedido queda ligado a la visita | | | |
| T12-06 | Cambiar el día de una visita sin rastreo | | | |
| T13-01 | Ver el PDF y revisar su contenido | | | |
| T13-02 | Compartir | | | |
| T13-03 | Borrador y cancelada | | | |
| T13-04 | Idioma | | | |
| T13-05 | Sin señal | | | |
| T13-06 | Datos vigentes | | | |
| T13-07 | Orden larga y logo | | | |
| T13-08 | Quién puede ver el PDF | | | |
| T14-01 | La pestaña en Análisis de ventas | | | |
| T14-02 | El cálculo es correcto | | | |
| T14-03 | Una compra nueva mueve la frecuencia | | | |
| T14-04 | El panel en la ficha del cliente | | | |
| T14-05 | En el formulario de la visita (celular) | | | |
| T14-06 | En el informe del supervisor | | | |
| T14-07 | (Opcional) Historial importado y alcance por vendedor | | | |
| T15-01 | El celular en inglés | | | |
| T15-02 | La web en inglés, sin reiniciar | | | |
| T16-01 | La lista del vendedor | | | |
| T16-02 | Abrir la orden de otro vendedor | | | |
| T16-03 | Todo lo demás también se acota | | | |
| T16-04 | Los otros roles ven todo | | | |
| T16-05 | De quién es una orden | | | |
| T17-01 | «Fecha requerida» en el celular | | | |
| T17-02 | Fechas del informe y de las visitas | | | |
| T17-03 | Fechas y horas en la web | | | |
| T17-04 | (Opcional) Portal del cliente y aparato de almacén | | | |
| E2E-01 | Mañana: el vendedor sale a la ruta | | | |
| E2E-02 | En CLI-A: pedido con foto, Todos, precio ajustado y medio | | | |
| E2E-03 | Compartir el PDF y un cambio | | | |
| E2E-04 | Segundo pedido con término distinto y un pedido por teléfono | | | |
| E2E-05 | Tarde: el informe del día | | | |
| E2E-06 | Supervisor, almacén, facturación y análisis | | | |
| M-01 | Qué ve y qué puede cada rol (web) | | | |
| M-02 | Qué ve y qué puede cada rol (celular) | | | |
| M-03 | Mis pedidos solo muestra lo mío | | | |
| M-04 | Sin permiso no hay botón | | | |
| M-05 | Módulo apagado | | | |
| M-06 | La plantilla Ventas no cambió permisos ajenos | | | |
| M-07 | Permiso nuevo y roles ya clonados | | | |
| M-08 | Avisos solo a quien corresponde | | | |
| C-01 | Pantallas del celular (tanda 1 y 2) | | | |
| C-02 | Pantallas del celular (ruta e informe) | | | |
| C-03 | Pantallas de la web (ventas) | | | |
| C-04 | Pantallas de la web (análisis) | | | |
| C-05 | Los PDF y los exportes | | | |
| C-06 | Fechas con calendario ícono | | | |
| N-01 | Paquete incompleto: 2 de 6 | | | |
| N-02 | Precio bajo el mínimo (y por encima de la lista) | | | |
| N-03 | Borrar un pedido ya recolectado | | | |
| N-04 | Borrador esperando autorización por vencido | | | |
| N-05 | Someter el informe con visitas pendientes | | | |
| N-06 | Visita nueva después de someter | | | |
| N-07 | Volver a someter un día ya sometido | | | |
| N-08 | Visita sin señal en el informe | | | |
| N-09 | Reabrir un informe que no está sometido | | | |
| N-10 | Borrar una visita con pedido | | | |
| N-11 | Validaciones del formulario de la visita | | | |
| N-12 | Confirmar o descartar más de lo que queda | | | |
| N-13 | Cancelar una orden con algo por confirmar | | | |
| N-14 | Cerrar con faltante una línea con algo por confirmar | | | |
| N-15 | Confirmar parcial con un cliente sin crédito | | | |
| N-16 | Aprobar sin permiso o sin motivo | | | |
| N-17 | Término de pago y vencido a la vez | | | |
| N-18 | Modificar una orden con término pendiente | | | |
| N-19 | Corregir horas: fuera de rango | | | |
| N-20 | Registrar visita sin GPS con llegada de más de 24 horas | | | |
| N-21 | Frecuencia con otra ventana o con muchos clientes | | | |
| N-22 | Un cliente sin compras y uno con una sola | | | |
| N-23 | Orden vieja con piezas sueltas de un producto que ahora es por paquete | | | |
| N-24 | Producto sin foto en el PDF y orden sin entrega | | | |
| N-25 | Dos personas, el mismo informe | | | |
| N-26 | Sin permiso de ubicación | | | |
| N-27 | Se acaba el inventario al confirmar o cambiar | | | |

### 6.3 Plantilla para reportar un hallazgo

Copie esto, un hallazgo por bloque:

```
HALLAZGO H-___
Caso:            (por ejemplo T7-03)
Pantalla:        (nombre exacto y dónde: web o celular, rol y cuenta)
Idioma / tema / ancho:  (es o en, claro u oscuro, 360 px o ancho normal)
Pasos para repetirlo:
  1.
  2.
  3.
Esperado:        (lo que dice el libreto o el manual)
Obtenido:        (lo que pasó; el mensaje exacto con su código si salió uno)
Captura:         (archivo; sin datos reales a la vista)
Gravedad:        Alta (bloquea o da un total mal) / Media / Baja (texto o detalle visual)
Quién y cuándo:
```

Gravedad sugerida: **Alta** si un total, una reserva, una factura o un permiso sale mal; **Media** si un mensaje o un botón no corresponde; **Baja** si es un texto, un acento o un detalle visual.

---

## 7. Dudas / no verificado

> LUIS: estas dudas se aclaran con usted o con el equipo técnico antes de dar por válidos los casos que las usan.

Cosas que el manual no deja claras, que no se pudieron comprobar leyendo o que el libreto supone. 

1. **Fotos (requerimiento 3) y «Todos» (requerimiento 4) no están descritos en el manual funcional** (capítulo 48 describe la foto del producto en la web y cita el requerimiento solo en las capturas y el commit). El libreto los toma del código y de los textos de la interfaz (`SALES_ORDER.PRODUCTS.*` y `salesWizard.products.allTab`) y del mensaje del commit de la tanda 1. Falta confirmar: si en la app la foto también sale en el **carrito** y el **tamaño** exacto del cuadrito.
2. **Tipo de precio en el celular (requerimiento 8):** tampoco hay sección en el manual; los nombres (Oferta, Precio especial, Precio de cadena, Precio regular) salen de los textos de la app. El texto «Precio regular» se muestra como texto, no como chip.
3. **Botón de aprobar el término:** el manual 70 §13 dice «Aprobar»; en la pantalla el botón se llama **«Autorizar»** (`salesAuth.approve.button`; el de rechazar sí es «Rechazar»). Confirmar si el nombre del botón es el definitivo para los cambios de término.
4. **Dónde se escoge el término en la app:** el manual 48 §12 lo describe en la web («debajo de la forma de pago», paso Cliente) y la app tiene el componente `PaymentOptionsPicker` con el aviso de aprobación, pero **no dice en qué paso**. El caso T2-08 dice «donde sale «Forma de pago del cliente»».
5. **Datos de prueba:** no hay un script que cargue los clientes, productos, precios especiales y roles de este libreto. Se crean a mano desde las pantallas. Hay un script de datos para el libreto de almacén (`scripts/pruebas/preparar-datos-libreto-almacen.sql`), pero **no** está comprobado que sirva para ventas y rutas.
6. **Historial de compras para la frecuencia (T14):** la frecuencia cuenta días **distintos**. Los pedidos hechos hoy no se pueden fechar atrás, así que para probar «Cada N días» hace falta un cliente con **historial importado de QuickBooks** o con pedidos de días anteriores, o repetir pedidos en varios días. El manual no dice cómo cargar un historial de prueba.
7. **Catálogos del informe (inventario y competencia):** el manual 78 dice que se configuran **por el API** (`sales.analysis.manage`); no hay pantalla. El libreto solo prueba los valores de fábrica. Falta confirmar si habrá pantalla.
8. **Quién ve los botones Confirmar/Descartar de lo por confirmar:** el manual dice «el dueño del pedido o quien tenga `sales.modify`» y que otra persona recibe 403, pero no dice si la pantalla **esconde** los botones a quien no puede (por ejemplo A1, que ve todas las órdenes). El libreto solo prueba al dueño, a O1/S1 y a V1b (que no ve la orden: 404).
9. **Roles propios de vendedores:** la actualización de la base dio `sales.viewall` a todo rol activo con `sales.view` menos los llamados `Sales`; un rol de vendedores con **otro nombre** ve todas las órdenes hasta que el administrador le quite el permiso. Hay que revisar los roles de los vendedores reales antes de abrirles el acceso (M-06).
10. **Matriz M-01:** los «sí/no» salen de las plantillas de `PermissionCatalog`. No se verificó permiso por permiso en la base de TEST (podría haber diferencias por roles ya clonados). `sales.price` se supone solo del administrador (la plantilla Ventas no lo trae).
11. **Cobros y facturación del cheque recogido (E2E-06 paso 4):** el manual 78 dice que «Cobro recogido» es solo un monto informativo del informe; **no** dice que genere un cobro en Procesar entregas ni en Facturación. El libreto pide solo que el monto salga en el informe y que la factura cuadre con lo despachado.
12. **«Reabrir» desde la lista y notificaciones por correo:** el aviso del informe sometido sale solo por la campana (la regla «Ventas: informe de visitas sometido» nace solo con campana); el correo solo si el administrador lo agrega en Reglas de aviso y el dueño lo pide: **no se prueba aquí**.
13. **Ruta de la visita con GPS (T12-01, T12-02, T5-03):** los casos con rastreo real necesitan salir a la calle con el teléfono (permiso «Permitir todo el tiempo» y el aviso de privacidad). No se pueden probar de escritorio.
14. **Sin conexión:** el manual 75 no está en las fuentes de este libreto (solo se cita). Los casos sin conexión (T7-07, T8-03, T11-05) se limitan a lo dicho en los capítulos 48, 68 y 78.
15. **Caducidad (T2-09):** requiere cambiar las horas en Ajustes y esperar; se deja como opcional.
16. **Los números de capítulo del manual** (por ejemplo «68 §3.10», «70 §13», «18 §32 y §33») se tomaron de los propios capítulos; si cambian los índices del manual, ajustar los enlaces.
17. **Nombres en inglés (formato nuevo del 2026-12-17).** Los nombres de menús y botones de los pasos se tomaron de `web-app/src/kernel/i18n/en.json` y `app-movil/src/lang/en.json` y se comprobó que cada uno existe. Lo que no tiene una clave exacta quedó en español: los chips que vienen del catálogo del servidor («Presenté la oferta», «Compradora», «Evalúa la oferta», «Tomé orden», «Recogí cheque/cobro»), los textos con número («Paquete de 6», «Confirmado: N», «Hace 15 min») y «Seguimiento», que en `en.json` tiene dos traducciones distintas (Tracking y Follow-up). La ruta «Settings → Brand» (Settings (*Ajustes*) → Brand (*Marca*)) no se pudo verificar entera en `en.json`: «Ajustes» tiene dos traducciones (Settings y Adjustments). En la web, la pantalla del asistente se titula «Guided order» y el botón que la abre es «New order»; en el celular el botón es «New order». **Confirmar en pantalla** cada nombre antes de la corrida oficial.
18. **Mensajes de error en español.** Los mensajes exactos se copiaron del manual (en español) y se dejan así en la columna «Qué debe ver». Con la interfaz en inglés (T15-01) saldrán en inglés cuando el servidor tenga la traducción: en ese caso se compara el sentido, no las letras.
