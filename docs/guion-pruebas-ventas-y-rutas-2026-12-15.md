# Guión de pruebas: Ventas y rutas (tandas 1 a 3, los 15 requerimientos)

Documento de trabajo (2026-12-15) para que Luis, los supervisores y los vendedores prueben, **a modo de prueba**, todo lo construido en las tandas 1, 2 y 3 de «Ventas y rutas». Parte de la reunión de vendedores del 2026-12-15 y del plan [ventas-y-rutas-plan-2026-12-15.md](ventas-y-rutas-plan-2026-12-15.md), sección «Guión de pruebas».

La fuente de cada resultado esperado son los capítulos del manual ya escritos: [48 Pedido guiado](manual/48-pedido-guiado.md), [18 Órdenes de venta](manual/18-ordenes-de-venta.md), [55 Precios especiales y ofertas](manual/55-precios-especiales-y-ofertas.md), [68 Ruta del vendedor](manual/68-ruta-del-vendedor.md), [70 Autorización de ventas](manual/70-autorizacion-de-ventas-a-clientes-con-vencido.md), [77 PDF de la orden de venta](manual/77-pdf-de-la-orden-de-venta.md), [78 Informe diario de visitas](manual/78-informe-diario-de-visitas.md), [06 Inventario y almacén](manual/06-inventario-y-almacen.md), [01 Plataforma y seguridad](manual/01-plataforma-y-seguridad.md) (fechas) y la [FAQ](manual/faq.md). Si algo de este guión no coincide con lo que se ve en pantalla, **eso es un hallazgo**: anótelo con la plantilla de la sección 5.

## Cómo está organizado

| Sección | Qué trae |
|---|---|
| 0. Preparación | Advertencias, ambiente, cuentas por rol, datos de ejemplo, APK, qué se prueba en web y qué en celular, glosario de nombres es/en |
| 1. Casos por requerimiento | Un bloque por requerimiento (T1 a T15) y dos de la tanda 2 (T16 y T17); cada caso dice Quién, Dónde, Pasos, Esperado y Efectos en otros módulos |
| 2. Casos de punta a punta | Un día completo de ventas, de la calle a la factura y al Análisis de ventas (E2E-01 a E2E-06) |
| 3. Permisos, idiomas, tema, 360 px y fechas | Matriz por rol (M-01 a M-08) y checklist por pantalla nueva (C-01 a C-06) |
| 4. Casos negativos y de borde | N-01 en adelante |
| 5. Hoja de resultados y plantilla de hallazgos | Tabla para copiar a una hoja de cálculo |
| 6. Dudas / no verificado | Lo que el manual no deja claro o no se pudo comprobar |

**Cómo leer un caso.** El número `T7-03` es el requerimiento 7, caso 3. «Esperado» trae el mensaje **exacto** (con su código HTTP cuando lo tiene) copiado del manual o de los textos de la interfaz. «Efectos» son lo que hay que mirar **en otros módulos** aunque el caso no los toque: inventario, recolección, facturación, análisis, avisos. Un caso está OK solo si lo esperado **y** sus efectos se cumplen.

---

## 0. Preparación

### 0.1 Advertencias (leer antes de empezar)

1. **Se prueba en el ambiente de pruebas (TEST), nunca en producción.** Nada de este guión se corre contra los datos reales de ningún cliente. Los clientes, productos y pedidos de prueba llevan el prefijo `PRUEBA-` para reconocerlos y limpiarlos después.
2. **Correo.** Los avisos de este guión (informe sometido, término de pago por aprobar, etc.) salen **por la campana**; las reglas de correo solo se prueban si el dueño lo pide. **Nadie usa Brevo para «comprobar» nada**: hay una cuota diaria de 300 correos que ya se agotó una vez. En TEST, **todo correo a direcciones que no sean `@cerevelo.com` se desvía a `teikem@cerevelo.com`**: eso es por diseño, no un error. No pongan correos de clientes reales en los clientes de prueba.
3. **Compartir el PDF (T13) con el teléfono**: mándelo a su propio WhatsApp, a Drive o a «Guardar», **no a un cliente real**.
4. **No se recrea ni se restaura la base** para probar. Si un dato de prueba queda mal, se corrige o se cancela; no se borra nada «a mano» en la base.
5. **Una persona a la vez por cuenta de prueba**: dos sesiones con la misma cuenta mezclan los resultados (por ejemplo, el informe del día).
6. Tome captura de cada FALLA (sin datos reales a la vista) y anótela con la plantilla de la sección 5.

### 0.2 Ambiente

- Web de pruebas: la dirección del ambiente TEST que indique el dueño (la app de TEST apunta de fábrica a `https://test.advancelogisticspr.com`). Todas las cuentas de abajo se crean **ahí**.
- Hora y día: el informe diario y la frecuencia de compra dependen del día de la compañía; anote el día en que prueba.
- Para los casos con dos personas a la vez (por ejemplo T10-09) conviene tener la web abierta en la computadora y la app en el celular.

### 0.3 Cuentas de prueba por rol

Las crea el administrador en **Roles y usuarios** (Roles & users). Las claves las maneja cada quien; **no se escriben en este documento ni en las hojas de resultados**. Los permisos salen de las plantillas de rol del sistema (dato verificado en `PermissionCatalog`); el administrador debe **comprobar los permisos de cada cuenta** antes de empezar.

| Cuenta | Rol (plantilla) | Permisos que importan para este guión | Se usa para |
|---|---|---|---|
| **V1** vendedor (sin `sales.viewall`) | Ventas (`Sales`) | `sales.view`, `sales.create`, `sales.cancel`, `sales.fieldtrack`, `sales.offline`; **sin** `sales.viewall`, `sales.price`, `sales.modify`, `sales.payment.loosen`, `sales.payment.approve`, `sales.analysis.view`, `sales.visitreport.review` | Casi todo lo del celular y la web del vendedor |
| **V1b** otro vendedor | Ventas (`Sales`) | Igual que V1 | Probar que un vendedor no ve ni toca lo de otro (T16, T10, N-xx) |
| **V2** vendedor que puede cambiar el término | Un rol propio copiado de «Ventas» al que el administrador agrega **«Cambiar términos de pago»** (`sales.payment.loosen`), **sin** «Aprobar cambios de término de pago» | `sales.payment.loosen` sin `sales.payment.approve` | T2 (término de pago pendiente) |
| **S1** supervisor de ventas | Supervisor de ventas (`SalesSupervisor`) | `sales.payment.approve`, `sales.payment.loosen`, `sales.visitreport.review`, `sales.viewall`, `sales.pricelist`, `sales.modify`, `sales.analysis.view` y `.manage`, `sales.fieldtrack`, `sales.create`, `sales.offline` | Aprobar, revisar informes, precios especiales, Análisis de ventas |
| **O1** oficina de ventas | Oficina de ventas (`SalesOffice`) | `sales.payment.approve`, `sales.visitreport.review`, `sales.viewall`, `sales.modify`, `sales.analysis.view`, `sales.create` | Ver todo, aprobar término, modificar órdenes |
| **A1** almacén | Operador de almacén (`WarehouseOperator`) | `sales.view`, `sales.viewall`, `sales.backorder`, recolección y empaque | Recolectar y despachar solo lo confirmado |
| **ADM** administrador | Admin de compañía (`TenantAdmin`) | Todos | Preparar datos, configurar, casos con `sales.price` |

Cada cuenta debe tener el módulo **Órdenes de venta** (`SALES_ORDERS`) encendido para la compañía de prueba. El supervisor **entra a Análisis de ventas** con `sales.analysis.view`; sin `sales.visitreport.review` la pestaña Informes de visitas no sale.

### 0.4 Datos de ejemplo (los prepara ADM antes de empezar)

No hay un script de carga para este guión: los datos se crean desde las pantallas (véase la sección 6). Prefijo `PRUEBA-` en todo.

| Dato | Cómo debe quedar | Lo usan |
|---|---|---|
| **2 marcas**: `PRUEBA-MARCA-A` y `PRUEBA-MARCA-B` | Cada una con 4 o 5 productos activos con precio de lista y existencia suficiente (por ejemplo 100 unidades por producto) en el almacén de la compañía | T4, T8, T9 |
| **PROD-A1** (marca A) | Precio de lista 10.00; con **foto**; existencia 100 | T3, T7, T9, T10, T13 |
| **PROD-A2** (marca A) | **Sin foto**; precio de lista 5.00 | T3 |
| **PROD-PAQ6** (marca B) | Con **empaque de 6 unidades** y la casilla **«Se vende solo por paquete»** marcada; existencia 60 | T6 |
| **PROD-EMP6** (marca B) | Con empaque de 6 pero **sin** la casilla; existencia 60 | T6-07 |
| **KIT-OFERTA** y una **oferta publicada y vigente** | Un kit de oferta o una oferta de un producto, con foto, vigente hoy y para el cliente de prueba; **más un producto en oferta** | T3, T8 |
| **CLI-A** (cliente de prueba A) | Precio especial en PROD-A1 de **10.00** con **«Permitir ajuste del vendedor»** y **Precio mínimo 8.00**; término de pago **Crédito 30 días**; ruta de venta y representante de V1; dirección con pueblo; sin facturas vencidas | T7, T2, T9, T13, T14 |
| **CLI-B** (cliente de prueba B) | Precio especial en PROD-A2 con ajuste permitido y **mínimo distinto** (por ejemplo precio 5.00, mínimo 4.00); forma de pago contra entrega (COD); dirección en otro pueblo; ruta de V1 | T7, T10, T12 |
| **CLI-C** (cliente de prueba C) | Sin precios especiales; de una **cadena** que tenga un precio de cadena en PROD-A2; con **historial de compras** (3 o más compras en días distintos de los últimos 6 meses: importadas o ya pedidas) | T8, T14 |
| **Un término de pago distinto del de CLI-A** | Por ejemplo **Crédito 60 días** disponible en el catálogo | T2 |
| **Roles y cuentas** | Las de 0.3 | Todo |
| **Catálogos del informe** | Categorías de inventario (Monitores, Tirillas, Lancetas, Lanzadores) y marcas de la competencia: ya vienen de fábrica en cada compañía | T1 |
| **Un contacto** en CLI-A | Para escogerlo en «¿Con quién hablé?» | T1 |
| **Logo** de la compañía en Ajustes → Marca (versión para fondo claro, PNG, JPG o WebP) | Para el PDF | T13 |

Antes de empezar, ADM anota la **existencia (Disponible y Reservado)** de PROD-A1, PROD-A2 y PROD-PAQ6 en **Productos e inventario** (Products & inventory): sirve de punto de partida para verificar las reservas.

### 0.5 El APK del celular

- **El APK que ya está instalado no sirve para este guión.** No trae el PDF de la orden ni «Compartir PDF» (le faltan los módulos de archivos y compartir), ni las pantallas nuevas de las tandas 2 y 3 (Mis pedidos con Editar/Cambiar/Borrar, Confirmar parcial, Informe del día, Corregir horas). Hace falta **construir uno nuevo**.
- Se construye con `scripts\construir-apk.ps1 -App movil -Test` (la app del vendedor, ambiente TEST; el script pide la contraseña de la llave de firma, que la maneja Luis). `scripts\construir-apks-test.ps1` construye los tres APK de TEST de una vez. El APK sale en `F:\Download\TeikemApp` con el nombre `TeikemTest-<versión>-c<código>.apk`.
- Se instala **encima** del anterior sin desinstalar (conserva la configuración del teléfono). Verifique al abrir que la app dice **TEST** y que apunta al servidor de pruebas.
- Para los casos sin conexión, antes de salir de la señal hay que tocar **«Actualizar datos»** (descarga de la cartera, precios y mínimos).

### 0.6 Qué se prueba en la web y qué en el celular

| Qué | Dónde |
|---|---|
| Pedido guiado en la computadora (Todos, paquete, precio ajustado, Confirmar parcial, medio del pedido, término de pago) | **Web**: Ventas › Órdenes de venta › Nueva orden |
| Pedido en el teléfono (fotos, Todos, tipo de precio, paquete, mínimo, Confirmar parcial, medio) | **Celular**: Pedidos › Nuevo pedido |
| Mis pedidos: Editar, Cambiar, Borrar, Ver PDF, Compartir PDF, Por confirmar | **Celular**: Pedidos › Mis pedidos |
| Ruta de visitas, Registrar visita (sin GPS), Corregir horas, Informe del día | **Celular** (con GPS real para los casos con rastreo; el sin GPS se puede probar en cualquier lugar) |
| Informes de visitas (lista, detalle, PDF, Excel, Reabrir) | **Web**: Análisis de ventas › Informes de visitas |
| Ruta del vendedor (duración, con venta y sin venta, jornada «Sin rastreo») | **Web**: Análisis de ventas › Ruta del vendedor |
| Frecuencia de compra | **Web**: Análisis de ventas › Frecuencia de compra, y la ficha del cliente; **celular**: formulario de la visita |
| Pendientes de autorización (aprobar o rechazar término de pago) | **Web**: Ventas › Pendientes de autorización |
| Precios especiales con mínimo | **Web**: Clientes y contratos › ficha del cliente › Precios especiales |
| Producto «Se vende solo por paquete» | **Web**: Productos e inventario › Editar producto |
| Inventario, recolección, facturación | **Web**: Productos e inventario, Recolección y empaque, Facturación, Procesar entregas |

### 0.7 Glosario de nombres (español, y entre paréntesis el nombre en inglés de la interfaz)

**Web** (menú lateral y pantallas)

| Español | English |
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

**Celular** (app del vendedor)

| Español | English |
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

## 1. Casos por requerimiento

> Convenciones: «Efectos» lista lo que hay que comprobar **fuera** de la pantalla del caso. Si un efecto no aplica, se omite. Las existencias se miran en **Productos e inventario** (columnas Disponible y Reservado).

### Bloque T1 — Informe diario de visitas (requerimiento 1)

Manual: [78](manual/78-informe-diario-de-visitas.md). Preparación: V1 con una jornada del día, al menos 3 visitas hoy (una con pedido ligado, una sin pedido, una sin formulario) y S1 con la pestaña Informes de visitas.

#### T1-01 — El informe del día llega lleno
- **Quién:** V1 (`sales.fieldtrack`). **Dónde:** celular, Inicio › Informe de visitas (o Ruta de visitas › Informe del día).
- **Pasos:** 1) Abrir el informe del día de hoy. 2) Mirar el encabezado, los conteos y la lista **Visitas del día**.
- **Esperado:** «Día del informe» = hoy; estado **Borrador** y la ruta; conteos Visitas, Pendientes, Pedidos, Ventas (y debajo Completas, Cobros, Cierres telefónicos, Propuestas, Seguimientos, Pueblos). Cada visita trae número, cliente, pueblo, llegada–salida, duración con su origen, el pedido ligado («Pedido OV-… · $») y el distintivo **Completa** o **Pendiente** con «Falta: …».
- **Efectos:** los pedidos del día coinciden con **Mis pedidos**; los pueblos salen de la dirección de cada cliente.

#### T1-02 — Contestar una visita tocando, sin escribir
- **Quién:** V1. **Dónde:** celular, Informe del día › tocar una visita sin pedido.
- **Pasos:** 1) En **¿Qué se hizo?** tocar «Presenté la oferta» y «Seguimiento». 2) En **¿Con quién hablé?** tocar «Compradora» y escoger el contacto de CLI-A. 3) En **Si no hubo orden, ¿por qué?** tocar «Evalúa la oferta». 4) En **Fecha de seguimiento** (aparece solo con «Seguimiento») escoger una fecha con el calendario. 5) En **Inventario que tiene la farmacia** subir Monitores y Tirillas con **+**. 6) En **Competencia** tocar una marca **En recetario** y otra **En piso**, y **+ Otra** con una marca escrita. 7) Escribir una **Nota breve**.
- **Esperado:** el indicador pasa de «Se guarda solo al tocar» a «Guardando…» y «Guardado» unos 0.8 segundos después del último toque; al final dice **Visita completa**. «+ Otra» deja la marca como chip con ✕ para quitarla.
- **Efectos:** al salir y volver a entrar, todo sigue marcado (se guardó como borrador).

#### T1-03 — «Igual que la última vez»
- **Quién:** V1. **Dónde:** celular, formulario de una **segunda** visita al mismo cliente (otro día, o la misma visita de otro día).
- **Pasos:** abrir el formulario de una visita nueva a CLI-A cuya visita anterior ya se contestó.
- **Esperado:** llegan llenos con quién habló, el inventario y la competencia de la visita anterior, con el aviso «Con quién hablaste, el inventario y la competencia vienen igual que la última vez ({fecha}). Cambia solo lo que sea distinto.»
- **Efectos:** cambiar solo el inventario y comprobar que lo demás se conserva.

#### T1-04 — Visita con pedido: «Tomé orden» solo y sin razón de no orden
- **Quién:** V1. **Dónde:** celular, visita con pedido ligado.
- **Pasos:** abrir el formulario de la visita que tiene pedido.
- **Esperado:** sale «Pedido de esta visita: OV-… · $…», «Tomé orden» ya marcada y, en lugar de la pregunta por qué no hubo orden, el texto «La visita tiene pedido: no hace falta la razón de no orden.»
- **Efectos:** en la web (T1-09) esa visita **no** cuenta en las barreras.

#### T1-05 — Cobro recogido
- **Quién:** V1. **Dónde:** celular, formulario de una visita.
- **Pasos:** 1) Tocar «Recogí cheque/cobro»: aparece **Monto cobrado**. 2) Escribir `abc`. 3) Escribir `250.00`. 4) Desmarcar «Recogí cheque/cobro».
- **Esperado:** con `abc` sale «Escribe el monto con números, por ejemplo 250.00 (menos de 1,000,000).»; con `250.00` se guarda; al desmarcar el campo desaparece.
- **Efectos:** el informe del día muestra «Cobros: 1 ($250.00)» mientras esté marcado (T1-09, tarjeta de cobros).

#### T1-06 — Visitas pendientes impiden someter
- **Quién:** V1. **Dónde:** celular, Informe del día.
- **Pasos:** 1) Con al menos una visita sin formulario (distintivo **Pendiente**, «Falta: …»), mirar el texto bajo el botón. 2) Tocar **Someter informe del día**. 3) En la hoja tocar **Ir a la primera**.
- **Esperado:** bajo el botón «Faltan visitas por completar: N. Complétalas antes de someter.»; la hoja dice «Quedan visitas por completar» con las visitas y lo que les falta; **Ir a la primera** abre su formulario. Una visita está pendiente mientras no tenga qué se hizo, con quién habló o, sin orden, por qué.
- **Efectos:** el informe sigue en **Borrador** y S1 no recibe aviso.

#### T1-07 — Someter el día
- **Quién:** V1; luego S1. **Dónde:** celular; luego campana de la web.
- **Pasos:** 1) Completar todas las visitas. 2) Escribir **Ruta o pueblos recorridos** y **Acciones para mañana**. 3) **Someter informe del día** › «¿Someter el informe del día?» › **Sí, someter**. 4) S1 abre la campana de avisos.
- **Esperado:** «Informe sometido. Se le avisó a tu supervisor.»; estado **Sometido**, solo lectura: arriba «Informe sometido» con la hora, sin botón Someter, en cada visita el candado «Informe sometido: solo lectura» y los chips apagados. S1 recibe el aviso «… sometió su informe de visitas del …».
- **Efectos:** V1 **no** recibe aviso de su propio informe; quien tenga `sales.visitreport.review` (S1, O1, ADM) sí. Las visitas nuevas de ese día se siguen registrando y salen como pendientes.

#### T1-08 — La lista del supervisor
- **Quién:** S1. **Dónde:** web, Análisis de ventas › **Informes de visitas** (Visit reports).
- **Pasos:** 1) Entrar con el período por omisión (7 días). 2) Filtrar por vendedor V1 y por estado Sometido. 3) Escribir en el buscador el nombre de V1. 4) Ordenar por Fecha. 5) Usar el menú de la tabla para exportar CSV, PDF y Excel.
- **Esperado:** tarjetas Informes, Sometidos, En borrador, Visitas y Visitas pendientes; tabla con Fecha, Vendedor, Ruta, Estado, Sometido el, Visitas, Completas, Pendientes, Pedidos, Total y Seguimientos; los tres formatos descargan.
- **Efectos:** un día con visitas que nadie llenó sale en **Borrador**; el período máximo es de 93 días.

#### T1-09 — El detalle: resumen, órdenes del día, visitas y seguimiento
- **Quién:** S1. **Dónde:** web, Informes de visitas › abrir el informe de V1.
- **Pasos:** mirar las tres secciones y el resumen narrativo; **Descargar PDF**; **Exportar a Excel**.
- **Esperado:** **1. Resumen del día** (visitas con y sin orden, órdenes, ventas, cobros, cierres telefónicos, propuestas, tiempo en clientes y promedio por visita, seguimientos; ventas por término de pago, barreras, oportunidades de seguimiento); **2. Órdenes del día** (cliente, pueblo, producto/oferta, cantidad, pago, número, total); **3. Visitas y seguimiento** (cliente y pueblo, horario con duración y su origen, frecuencia de compra, inventario tipo «M4, T25», orden o razón, encargado, nota, formulario completo o no); **Resumen narrativo** en el idioma de la pantalla. El PDF sale carta apaisada; el Excel trae las hojas Resumen, Órdenes del día y Visitas y seguimiento.
- **Efectos:** las ventas del resumen **coinciden** con la suma de los pedidos del día en Órdenes de venta y con lo que vio V1 en el celular; los pedidos tomados por teléfono salen sin visita con su medio.

#### T1-10 — Reabrir un informe
- **Quién:** S1; luego V1. **Dónde:** web, detalle del informe; luego celular.
- **Pasos:** 1) Con el informe Sometido, pulsar **Reabrir**. 2) Dejar el motivo vacío y confirmar. 3) Escribir el motivo y **Reabrir el informe**. 4) V1 abre el informe.
- **Esperado:** sin motivo «Escribe el motivo para reabrir el informe.»; con motivo «Se reabrió el informe de {vendedor}.»; el estado vuelve a Borrador con la marca **Reabierto**. V1 ve «El supervisor reabrió el informe: «{motivo}». Corrige lo que haga falta y vuelve a someterlo.» y recibe el aviso «Tu informe de visitas del … se reabrió». V1 corrige y vuelve a someter (T1-07).
- **Efectos:** el motivo queda en el historial y en el informe; el botón Reabrir solo sale con el informe Sometido.

#### T1-11 — El PDF del informe en el celular
- **Quién:** V1. **Dónde:** celular, Informe del día › **Ver PDF** / **Compartir PDF**.
- **Pasos:** con señal, abrir el PDF y compartirlo a un destino propio.
- **Esperado:** es el mismo PDF que ve S1 (T1-09), en el idioma de la app; el título de compartir es «Informe de visitas {fecha}». Sin señal: «Sin señal: no se pudo preparar el PDF. Inténtalo cuando tengas conexión.»
- **Efectos:** ninguno en otros módulos.

#### T1-12 — Cierre del día
- **Quién:** V1. **Dónde:** celular, Informe del día › **Cierre del día**.
- **Pasos:** escribir «Ruta o pueblos recorridos» (por ejemplo «Bayamón, Cataño») y «Acciones para mañana»; salir del campo; salir y volver a entrar.
- **Esperado:** se guardan al salir del campo y quedan escritos al volver.
- **Efectos:** salen en el informe que ve S1 (T1-09) cuando el día se somete.

### Bloque T2 — Autorización del cambio de término de pago (requerimiento 2)

Manual: [70 §13](manual/70-autorizacion-de-ventas-a-clientes-con-vencido.md) y [48 §12](manual/48-pedido-guiado.md). Preparación: V2 (puede cambiar el término, no aprobarlo), S1 y O1 (aprueban), CLI-A con Crédito 30 días, inventario de PROD-A1 anotado.

#### T2-01 — El vendedor pide un término distinto y la orden sigue su curso
- **Quién:** V2. **Dónde:** web, Ventas › Nueva orden (paso **Cliente**, «Forma de pago» y «Término del crédito»).
- **Pasos:** 1) Escoger CLI-A. 2) Cambiar el término del crédito a **Crédito 60 días** y escribir el motivo. 3) Mirar el aviso bajo la forma de pago. 4) Agregar 5 de PROD-A1 y **Enviar pedido**.
- **Esperado:** aviso «Al enviar la orden, este cambio queda pendiente de aprobación…»; al terminar «Se pidió autorización para cambiar el término de pago a Crédito (60 días); la orden sigue su curso y quedará pendiente hasta que se apruebe.» La orden queda **Solicitada** con el chip **«Pendiente de autorización del cambio de término»**.
- **Efectos:** **Inventario:** PROD-A1 baja 5 en Disponible y sube 5 en Reservado (se reserva completa). **Recolección y empaque:** la orden **no** aparece ni en el tablero de despacho. **Facturación:** no se factura (aunque la base sea «al solicitar»). **Avisos:** S1 y O1 reciben «Orden OV-… : cambio de término de pago por aprobar» en la campana.

#### T2-02 — El vendedor sin el permiso no puede cambiar el término
- **Quién:** V1. **Dónde:** web, Nueva orden (paso Cliente).
- **Pasos:** escoger CLI-A y mirar el campo de la forma de pago/término.
- **Esperado:** el término sale **fijo** con el del cliente («Es la forma de pago del cliente. Solo quien tiene el permiso «Cambiar términos de pago» puede cambiarla.»).
- **Efectos:** si se intenta por el API, la respuesta es 403 `Falta el permiso 'sales.payment.loosen'.` (solo equipo técnico).

#### T2-03 — La cola de autorizaciones
- **Quién:** S1. **Dónde:** web, Ventas › **Pendientes de autorización** (Pending authorization).
- **Pasos:** 1) Buscar la orden de T2-01. 2) Mirar la columna **Tipo**. 3) Usar el filtro **Tipo** con «Término de pago» y con «Vencido». 4) Abrir el detalle.
- **Esperado:** la fila tiene el tipo **Término de pago** y «Pide Crédito (60 días) · cliente: 30 días»; el filtro separa Vencido y Término de pago; el detalle explica «La orden ya está solicitada y con su inventario reservado…».
- **Efectos:** V2 (el vendedor) ve en su cola solo las suyas.

#### T2-04 — Aprobar
- **Quién:** S1 (o O1). **Dónde:** web, Pendientes de autorización › fila › **Autorizar**.
- **Pasos:** escribir un comentario (opcional) y confirmar. (El manual habla de «Aprobar»; el botón de la pantalla dice «Autorizar», véase la sección 6.)
- **Esperado:** la orden sigue con **Crédito 60 días**, el chip desaparece y **ya se puede despachar y facturar**; V2 recibe «Término de pago de la orden OV-…: aprobado».
- **Efectos:** **Recolección y empaque:** la orden aparece y A1 la puede recolectar. **Facturación:** la factura sale con el término aprobado. La ficha de CLI-A **no** cambia su término (el cambio es solo de la orden).

#### T2-05 — Rechazar
- **Quién:** S1. **Dónde:** web, Pendientes de autorización › **Rechazar** (con una segunda orden como la de T2-01).
- **Pasos:** 1) Rechazar sin motivo. 2) Rechazar con el motivo «Prueba de rechazo».
- **Esperado:** sin motivo «Escriba el motivo del rechazo.» (400); con motivo «Se rechazó la solicitud de la orden OV-….» La orden **vuelve a la forma de pago del perfil del cliente** (Crédito 30 días) y sigue su curso; la bitácora dice «Cambio de término de pago a … rechazado por …: … La orden vuelve a la forma de pago del cliente (…).» V2 recibe «Término de pago de la orden OV-…: rechazado».
- **Efectos:** el inventario sigue reservado; la orden ya se puede despachar con el término del cliente.

#### T2-06 — Qué bloquea mientras está pendiente
- **Quién:** O1 o A1; luego V2. **Dónde:** web, orden pendiente (nueva, como T2-01).
- **Pasos:** 1) Intentar despachar la orden desde su ficha. 2) Mirar Recolección y empaque y el tablero de despacho. 3) Cancelar la orden (V2 desde la web o la app).
- **Esperado:** el despacho responde 422 «La orden espera la autorización del cambio de término de pago: no se despacha ni se factura hasta que se apruebe o se rechace.»; la orden no sale en recolección ni en despacho. Cancelar **sí** se puede y la solicitud queda retirada.
- **Efectos:** al cancelar, el inventario reservado se libera; la solicitud sale de la cola de S1.

#### T2-07 — Retirar la solicitud
- **Quién:** V2 (quien la pidió). **Dónde:** web, orden pendiente › retirar la solicitud (también lo puede S1/O1).
- **Pasos:** retirar la solicitud.
- **Esperado:** la orden vuelve a la forma de pago del cliente y el chip desaparece; la solicitud sale de la cola.
- **Efectos:** no queda nada pendiente en la cola de S1; el inventario sigue reservado.

#### T2-08 — Desde el celular
- **Quién:** V2; luego S1. **Dónde:** celular, Nuevo pedido (donde sale «Forma de pago del cliente») y Mis pedidos.
- **Pasos:** 1) Tomar un pedido de CLI-A con un término distinto y el motivo. 2) Enviar. 3) Abrir Mis pedidos. 4) S1 aprueba en la web.
- **Esperado:** el texto «Al enviar el pedido, este cambio queda pendiente de aprobación…»; **Mis pedidos** muestra el chip «Pendiente de autorización del cambio de término» y el detalle explica qué se pidió; rechazado, el pedido vuelve al término del cliente.
- **Efectos:** igual que T2-01, T2-04 y T2-05.

#### T2-09 — (Opcional) Caducidad
- **Quién:** ADM y el equipo técnico. **Dónde:** Ajustes de la compañía (horas de caducidad; 48 por omisión).
- **Pasos:** bajar las horas a 1, dejar una solicitud sin decidir y esperar.
- **Esperado:** la solicitud caduca y la orden **vuelve a la forma de pago del cliente** (nunca se queda detenida); V2 recibe «Término de pago de la orden OV-…: caducado». Aprobar una caducada: 409 «La solicitud de autorización caducó: el vendedor puede volver a pedirla.»
- **Efectos:** restaurar las horas originales al terminar.

### Bloque T3 — Fotos en el pedido (requerimiento 3)

Manual: [48](manual/48-pedido-guiado.md) (foto del producto en el renglón). El recorrido y las capturas están en `docs/manual/frontend/img/prods-app-fotos-*`.

#### T3-01 — La foto en cada fila y su ampliación
- **Quién:** V1. **Dónde:** celular, Pedidos › Nuevo pedido › paso **Productos**.
- **Pasos:** 1) Escoger CLI-A. 2) En la lista, mirar PROD-A1 (con foto). 3) Tocar la foto. 4) Cerrar.
- **Esperado:** cada fila con foto muestra el cuadrito; al tocarlo se amplía a pantalla (accesibilidad «Ampliar la foto de {nombre}») y se cierra con «Cerrar la foto» o tocando fuera; el vendedor puede enseñársela al cliente.
- **Efectos:** ninguno.

#### T3-02 — Producto sin foto
- **Quién:** V1. **Dónde:** celular, paso Productos.
- **Pasos:** mirar PROD-A2 (sin foto).
- **Esperado:** el recuadro dice **Sin foto** y la fila no se rompe ni se estira (misma altura que las demás filas).
- **Efectos:** ninguno.

#### T3-03 — Foto de la oferta y del kit
- **Quién:** V1. **Dónde:** celular, paso Productos, arriba de la lista.
- **Pasos:** mirar la tarjeta de la oferta vigente y tocar su foto.
- **Esperado:** la tarjeta lleva el nombre de la oferta, su vigencia, el precio con el chip **Oferta** y la foto («Foto de la oferta {nombre}») que también se amplía; un kit sin foto usa la de su primera pieza con foto.
- **Efectos:** agregar la oferta al carrito y comprobar que el carrito conserva la foto/descripción.

#### T3-04 — En la web
- **Quién:** V1. **Dónde:** web, Nueva orden › paso **Productos**.
- **Pasos:** mirar el cuadrito de foto de PROD-A1; pasar el ratón, enfocarlo o tocarlo.
- **Esperado:** cuadrito de unos 44 px del alto del renglón; al pasar el ratón se ve grande; los productos sin foto no dejan hueco raro.
- **Efectos:** ninguno.

### Bloque T4 — «Todos» por omisión en las marcas (requerimiento 4)

#### T4-01 — En el celular
- **Quién:** V1. **Dónde:** celular, Nuevo pedido › paso **Productos**.
- **Pasos:** 1) Escoger CLI-A y avanzar a Productos. 2) Mirar la pestaña activa y el subtítulo.
- **Esperado:** la pestaña **Todos** (All) está activa; el subtítulo dice «Todos los productos»; se ven los productos y ofertas de **todas** las marcas.
- **Efectos:** ninguno.

#### T4-02 — Filtrar por una marca y volver
- **Quién:** V1. **Dónde:** celular, paso Productos.
- **Pasos:** 1) Tocar `PRUEBA-MARCA-B`. 2) Tocar **Todos** de nuevo. 3) En Todos escribir en **Buscar por SKU o nombre** el SKU de un producto de la marca A.
- **Esperado:** al tocar una marca solo salen sus productos («Todos los productos de PRUEBA-MARCA-B»); **Todos** vuelve a mostrar todo; el buscador en Todos encuentra productos de cualquier marca; sin resultados «Ningún producto coincide.»
- **Efectos:** ninguno.

#### T4-03 — En la web
- **Quién:** V1. **Dónde:** web, Nueva orden › paso Productos.
- **Pasos:** entrar al paso Productos; antes siempre quedaba escogida la primera marca.
- **Esperado:** la pestaña **Todos** viene activa y muestra productos de todas las marcas; escoger una marca los filtra.
- **Efectos:** ninguno.

#### T4-04 — Pedir productos de dos marcas desde «Todos»
- **Quién:** V1. **Dónde:** celular o web, paso Productos › carrito.
- **Pasos:** en Todos agregar 3 de un producto de la marca A y 6 de PROD-PAQ6 (marca B); abrir el carrito.
- **Esperado:** el carrito suma las dos líneas con sus cantidades y precios.
- **Efectos:** al enviar, las dos líneas reservan inventario (T6-05).

### Bloque T5 — Visita sin GPS (requerimiento 5)

Manual: [68 §3.10](manual/68-ruta-del-vendedor.md). Preparación: V1 sin jornada abierta, CLI-A y CLI-B con ubicación guardada (anotar la ubicación de cada una).

#### T5-01 — Registrar una visita sin encender el GPS
- **Quién:** V1 (`sales.fieldtrack`). **Dónde:** celular, **Ruta de visitas** (Visit route).
- **Pasos:** 1) Con la jornada **sin abrir**, pulsar **Registrar visita (sin GPS)**. 2) Buscar y tocar CLI-A. 3) En «¿Cuándo llegó?» tocar «Hace 30 min». 4) En «¿Ya salió?» dejar «Sigo aquí». 5) **Registrar**.
- **Esperado:** no se pide permiso de ubicación; la app dice «Visita a {cliente} registrada sin rastreo.»; la visita sale con el distintivo **Sin rastreo** en la sección «Visitas sin rastreo».
- **Efectos:** **Rutas/GPS:** la ubicación guardada de CLI-A **no cambia**. **Web** (Análisis de ventas › Ruta del vendedor): aparece la jornada **«Sin rastreo»** del día, sin mapa, con el aviso «Jornada «Sin rastreo»: las visitas se registraron sin GPS; no hay camino ni ubicaciones que pintar.»; la visita sale con Origen **Sin rastreo**, sin distancia ni km; debajo del mapa «Visitas sin rastreo que no salen en el mapa: N.»

#### T5-02 — Marcar la salida y la duración
- **Quién:** V1. **Dónde:** celular, Ruta de visitas › «Visitas sin rastreo».
- **Pasos:** 1) Antes de marcar salida, mirar si hay duración. 2) Pulsar **Marcar salida**.
- **Esperado:** sin salida **no hay duración** (nunca se estima en una visita sin rastreo); al marcarla aparece la duración **Medida**.
- **Efectos:** la web muestra la duración solo si se marcó la salida.

#### T5-03 — Con una jornada abierta
- **Quién:** V1 (en la calle). **Dónde:** celular.
- **Pasos:** 1) Con el GPS real, **Iniciar jornada** en «Persígueme» (o «Solo llegadas»). 2) **Registrar visita (sin GPS)** a CLI-B. 3) **Terminar jornada**.
- **Esperado:** la visita va **a esa jornada**, sin ubicación: no corta el camino ni cuenta en los km.
- **Efectos:** en la web la jornada muestra la visita en la tabla con Origen «Sin rastreo» y los km de la jornada no cambian por ella.

#### T5-04 — Llegada con «Ya salí (ahora)»
- **Quién:** V1. **Dónde:** celular, Registrar visita (sin GPS).
- **Pasos:** 1) Con «Ahora» marcado en «¿Cuándo llegó?», mirar si se ofrece «Ya salí (ahora)». 2) Escoger «Hace 15 min» y **Ya salí (ahora)**.
- **Esperado:** «Ya salí (ahora)» solo se ofrece si la llegada **no** fue «Ahora»; la visita queda con llegada y salida y su duración.
- **Efectos:** la duración sale en el informe del día (T1-01) con origen Medida.

#### T5-05 — La visita sin GPS entra al informe del día
- **Quién:** V1. **Dónde:** celular, Informe del día › **Agregar visita** (solo hoy).
- **Pasos:** agregar una visita a CLI-C con el mismo formulario.
- **Esperado:** es el mismo «Registrar visita (sin GPS)»: se busca cualquier cliente por número, nombre o teléfono; la visita aparece como **Pendiente** hasta que se conteste.
- **Efectos:** cuenta en «Visitas» del informe y en Ruta del vendedor.

### Bloque T6 — Se vende solo por paquete (requerimiento 6)

Manual: [06](manual/06-inventario-y-almacen.md) (casilla) y [48](manual/48-pedido-guiado.md). Preparación: PROD-PAQ6 (paquete de 6, casilla marcada), PROD-EMP6 (paquete de 6, sin casilla).

#### T6-01 — La casilla en el producto
- **Quién:** ADM. **Dónde:** web, Productos e inventario › Editar producto › junto al empaque.
- **Pasos:** 1) En un producto **sin empaque**, mirar la casilla **Se vende solo por paquete**. 2) Ponerle empaque (unidad y 6 unidades) y marcar la casilla. 3) Quitar el empaque.
- **Esperado:** sin empaque la casilla está **deshabilitada**; con empaque se marca y muestra «En los pedidos de venta la cantidad debe ser múltiplo de las unidades por empaque (paquete de 6: 6, 12, 18…).»; **quitar el empaque la desmarca sola**.
- **Efectos:** por el API, marcarla sin empaque da 400 «Para venderse solo por paquete, el producto debe tener un empaque con sus unidades (mayor que 0).» (solo equipo técnico).

#### T6-02 — Pedir de 6 en 6 en la web
- **Quién:** V1. **Dónde:** web, Nueva orden › Productos.
- **Pasos:** 1) Mirar el renglón de PROD-PAQ6. 2) Pulsar «Agregar un paquete de …» dos veces. 3) Pulsar «Quitar un paquete de …». 4) Teclear `2` en la cantidad. 5) Corregir a `12`.
- **Esperado:** el renglón dice en chico **«Paquete de 6»**; **+** y **−** saltan de 6 en 6 (6, 12, 6); con `2` sale en rojo bajo el renglón «La cantidad de {SKU} debe ser múltiplo de 6 (paquete de 6 unidades). Por ejemplo: 6, 12, 18.» y **Siguiente** no avanza («Hay cantidades que no son múltiplo de su paquete: corríjalas (el detalle sale en rojo bajo cada producto).»); con `12` avanza.
- **Efectos:** ninguno todavía (véase T6-05).

#### T6-03 — Pedir de 6 en 6 en el celular
- **Quién:** V1. **Dónde:** celular, paso Productos.
- **Pasos:** agregar PROD-PAQ6 con **+** y **−** («Un paquete más de {nombre}», «Un paquete menos de {nombre}»); teclear 2.
- **Esperado:** «Paquete de 6» en el renglón y en el carrito; **+/−** saltan de paquete en paquete; con 2 sale en rojo «La cantidad de {SKU} debe ser múltiplo de 6 (paquete de 6 unidades). Por ejemplo: 6, 12, 18.» y no deja avanzar ni enviar.
- **Efectos:** ninguno.

#### T6-04 — Desde una cantidad suelta
- **Quién:** V1. **Dónde:** web o celular.
- **Pasos:** teclear `7` y pulsar **+**; en otra prueba, teclear `7` y pulsar **−**.
- **Esperado:** de 7, **+** da 12 y **−** da 6 (van al múltiplo de al lado).
- **Efectos:** ninguno.

#### T6-05 — Reserva en unidades, no en paquetes
- **Quién:** V1; luego ADM. **Dónde:** pedido de 12 de PROD-PAQ6 (dos paquetes) y **Enviar pedido**.
- **Pasos:** enviar el pedido; mirar PROD-PAQ6 en Productos e inventario.
- **Esperado:** el pedido queda con cantidad **12** (unidad base).
- **Efectos:** **Inventario:** Reservado sube **12** y Disponible baja 12 (no 2). **Recolección y empaque:** A1 recolecta 12 unidades. **PDF y factura:** cantidad 12.

#### T6-06 — Un producto con empaque pero sin la casilla
- **Quién:** V1. **Dónde:** pedido, PROD-EMP6.
- **Pasos:** pedir 2 de PROD-EMP6.
- **Esperado:** se acepta (se sigue pidiendo de a uno); no dice «Paquete de».
- **Efectos:** ninguno.

#### T6-07 — Modificar una orden ya solicitada
- **Quién:** O1 (`sales.modify`). **Dónde:** web, Modificar una orden con PROD-PAQ6 (12) › cambiar a 4.
- **Pasos:** poner `4` y guardar; luego `18`.
- **Esperado:** con 4, 400 «La cantidad de {SKU} debe ser múltiplo de 6 (paquete de 6 unidades). Por ejemplo: 6, 12, 18.» (en la vista previa sale como bloqueo); con 18 se acepta.
- **Efectos:** con 18 la reserva sube a 18.

#### T6-08 — (Opcional) Importar la casilla
- **Quién:** ADM. **Dónde:** web, importación de productos, columna «Se vende solo por paquete (SÍ/NO)».
- **Pasos:** importar una fila con `SÍ`, otra con `NO`, una vacía y una con `quizás`.
- **Esperado:** SÍ/NO (también 1/0, true/false) se aplican; vacía deja el producto como está; `quizás` da error de fila «Indique si se vende solo por paquete con SÍ o NO (también 1 o 0).»
- **Efectos:** ninguno.

### Bloque T7 — Precio ajustado y precio mínimo (requerimiento 7)

Manual: [55 §13](manual/55-precios-especiales-y-ofertas.md) y [48 §11](manual/48-pedido-guiado.md). Preparación: CLI-A con PROD-A1 a 10.00, ajuste permitido, mínimo 8.00.

#### T7-01 — Configurar el ajuste y el mínimo
- **Quién:** S1 (`sales.pricelist`). **Dónde:** web, Clientes y contratos › ficha de CLI-A › **Precios especiales**.
- **Pasos:** 1) **Agregar precio especial** para PROD-A1 a 10.00. 2) Marcar **Permitir ajuste del vendedor**: aparece **Precio mínimo**. 3) Guardar con el mínimo vacío. 4) Probar mínimo 12.00. 5) Guardar con 8.00.
- **Esperado:** sin mínimo «Indique el precio mínimo (mayor que cero) para permitir el ajuste del vendedor.» (400); con 12.00 «El precio mínimo no puede ser mayor que el precio especial.» (400); con 8.00 se guarda y la tabla muestra el chip **Mín. $8.00**. Quitar la casilla borra el mínimo. En la ficha de una **cadena** la casilla **no** existe (por el API: «El ajuste del vendedor se configura en los precios especiales de un cliente, no de una cadena.»).
- **Efectos:** al **bajar después el precio** especial por debajo del mínimo (por ejemplo a 7.00) se rechaza con el mismo mensaje del mínimo mayor que el precio.

#### T7-02 — El vendedor baja el precio hasta el mínimo
- **Quién:** V1 (sin `sales.price`). **Dónde:** web, Nueva orden › Productos (CLI-A).
- **Pasos:** 1) Agregar PROD-A1. 2) Mirar la fila. 3) Cambiar el precio a 9.00. 4) Siguiente y **Enviar pedido**.
- **Esperado:** el precio es **editable** aunque V1 no tenga `sales.price`, con «Mínimo: $8.00» bajo el nombre; con 9.00 la línea dice **Precio ajustado**; avanza y se envía.
- **Efectos:** **Totales e IVU** se calculan con 9.00; la orden guarda 9.00 y conserva 10.00 como precio de lista (auditoría); **PDF** (T13) y **factura** salen con 9.00; **Análisis de ventas** cuenta lo vendido a 9.00.

#### T7-03 — Por debajo del mínimo
- **Quién:** V1. **Dónde:** web, paso Productos.
- **Pasos:** escribir 7.50 en el precio de PROD-A1.
- **Esperado:** en rojo bajo la fila «El precio de {SKU} no puede ser menor que el mínimo permitido para este cliente ($8.00).» y **Siguiente** no avanza («Hay un precio por debajo del mínimo permitido para este cliente: corríjalo para seguir.»).
- **Efectos:** ninguno (no se guardó nada).

#### T7-04 — No se puede subir del precio de lista
- **Quién:** V1. **Dónde:** web, paso Productos.
- **Pasos:** escribir 11.00.
- **Esperado:** «El precio de {SKU} solo se puede bajar: no puede pasar del precio de lista ($10.00).» y Siguiente no avanza. (Por el API, subirlo sigue dando 403 «Cambiar el precio exige el permiso de precios (sales.price).»)
- **Efectos:** ninguno.

#### T7-05 — Un producto sin la combinación
- **Quién:** V1. **Dónde:** web, paso Productos (CLI-A).
- **Pasos:** agregar PROD-A2 (CLI-A **no** tiene ajuste para él).
- **Esperado:** el precio **no** es editable para V1 (precio de lista) y no sale «Mínimo».
- **Efectos:** ninguno.

#### T7-06 — Quien tiene `sales.price` también respeta el mínimo
- **Quién:** ADM (con `sales.price`). **Dónde:** web, Nueva orden con CLI-A.
- **Pasos:** poner 12.00 en PROD-A1; luego 7.50.
- **Esperado:** 12.00 se acepta (cualquier precio, como siempre); 7.50 da el mismo aviso del mínimo y bloquea Siguiente.
- **Efectos:** ninguno.

#### T7-07 — En el celular, con y sin conexión
- **Quién:** V1. **Dónde:** celular, paso Productos (CLI-A).
- **Pasos:** 1) Mirar la fila de PROD-A1. 2) Escribir 7.50 y luego 9.00. 3) Tocar **Actualizar datos**, apagar los datos y repetir con un pedido sin conexión.
- **Esperado:** la fila trae un campo de precio con teclado numérico y «Lista: $10.00 · Mínimo: $8.00»; con 7.50 el aviso en rojo y Siguiente bloqueado; con 9.00 la fila dice «Precio ajustado». También sin conexión (el mínimo baja con la descarga).
- **Efectos:** al reconectar y enviar el pedido guardado, el servidor lo acepta con 9.00.

#### T7-08 — Cambiar de cliente un borrador con precio ajustado
- **Quién:** V1. **Dónde:** web, borrador con PROD-A1 a 9.00 de CLI-A.
- **Pasos:** volver al paso Cliente y cambiar a CLI-C.
- **Esperado:** un ajuste que el cliente nuevo no permite (o que queda por debajo de su mínimo) **toma el precio del cliente nuevo**.
- **Efectos:** el total del borrador se recalcula.

#### T7-09 — El mínimo también vale en modificaciones y desde Precios y ofertas
- **Quién:** O1 (`sales.modify`); ADM en Precios y ofertas. **Dónde:** web.
- **Pasos:** 1) Modificar una orden de CLI-A cambiando el precio de PROD-A1 a 7.00. 2) En **Precios y ofertas**, bajar el renglón de CLI-A a 7.00.
- **Esperado:** ambos dan 400 con el mensaje del mínimo («El precio de {SKU} no puede ser menor que el mínimo permitido para este cliente ($8.00).» y «El precio mínimo no puede ser mayor que el precio especial.»).
- **Efectos:** una oferta o la lista general **más barata** que el mínimo se acepta siempre (esa línea no se puede ajustar).

### Bloque T8 — Tipo de precio en el celular (requerimiento 8)

Preparación: CLI-A (precio especial), CLI-C (cadena y regular), un producto con oferta vigente, PROD-A2 con precio de cadena.

#### T8-01 — Las etiquetas coinciden con la web
- **Quién:** V1. **Dónde:** celular, paso Productos; y web, mismo cliente.
- **Pasos:** 1) Con CLI-A mirar PROD-A1. 2) Con CLI-C mirar PROD-A2 y otro producto sin lista. 3) Mirar el producto en oferta. 4) Repetir en la web (Nuevo pedido, o Precios y ofertas) y comparar.
- **Esperado:** PROD-A1/CLI-A muestra el chip **Precio especial**; PROD-A2/CLI-C muestra **Precio de cadena**; el que tiene oferta, **Oferta**; el resto, el texto **Precio regular**. El **precio** y el tipo del celular son **los mismos** que los de la web.
- **Efectos:** el tipo de precio sale también en el PDF de la orden (T13-01) y, si se ajustó, **Precio ajustado**.

#### T8-02 — Cambiar de cliente cambia las etiquetas
- **Quién:** V1. **Dónde:** celular, Nuevo pedido.
- **Pasos:** armar el pedido con CLI-A, volver al paso Cliente, escoger CLI-C y regresar a Productos.
- **Esperado:** los tipos y precios de cada producto se actualizan al cliente nuevo.
- **Efectos:** el carrito recalcula.

#### T8-03 — Sin conexión
- **Quién:** V1. **Dónde:** celular, tras **Actualizar datos**, sin señal.
- **Pasos:** tomar un pedido sin conexión de CLI-A y CLI-C.
- **Esperado:** las mismas etiquetas y precios que con señal.
- **Efectos:** al volver la señal y enviar, el servidor acepta los precios (si el precio cambió mientras tanto, el servidor lo dirá).

### Bloque T9 — Pedidos parciales: «Confirmar parcial» (requerimiento 9)

Manual: [48 §13](manual/48-pedido-guiado.md) y [18 §33](manual/18-ordenes-de-venta.md). Preparación: PROD-A1 con 100, anotar Disponible y Reservado.

#### T9-01 — Armar un pedido parcial en la web
- **Quién:** V1. **Dónde:** web, Nueva orden › carrito.
- **Pasos:** 1) Agregar 10 de PROD-A1 y 10 de PROD-A2. 2) Mirar el carrito: **Confirmar parcial** viene apagado. 3) Encenderlo. 4) En PROD-A1 escribir 4 en **Por confirmar**; en PROD-A2 escribir 10. 5) Mirar el resumen.
- **Esperado:** apagado por omisión (el pedido se confirma completo); la línea de PROD-A1 dice **Confirmado: 6** y su importe por confirmar; la de PROD-A2 queda toda por confirmar; el resumen muestra el total **de lo confirmado** y aparte «Por confirmar (no se cobra todavía)».
- **Efectos:** ninguno hasta enviar.

#### T9-02 — Enviar y qué se procesa
- **Quién:** V1; luego A1, O1. **Dónde:** web, **Enviar pedido**.
- **Pasos:** enviar el pedido de T9-01. Mirar la lista de Órdenes de venta, la ficha, el inventario, Recolección y empaque y Facturación.
- **Esperado:** mensaje «Se envía lo confirmado. Lo por confirmar se queda en la orden y se confirma o descarta después desde Órdenes de venta.» y al terminar «La orden quedó con líneas por confirmar: confírmelas o descártelas cuando el cliente responda.» La lista muestra el distintivo **Con líneas por confirmar** y existe el filtro del mismo nombre.
- **Efectos:** **Inventario:** PROD-A1 reserva **6** (no 10); PROD-A2 **no reserva nada**. **Recolección y empaque:** solo 6 de PROD-A1 (la orden no pide nada de PROD-A2). **Facturación:** la factura lleva solo lo confirmado. **IVU y total:** no incluyen lo por confirmar. **Análisis de ventas:** lo por confirmar **no** cuenta como vendido. **PDF y correo:** no muestran la línea toda por confirmar.

#### T9-03 — La ficha de la orden
- **Quién:** V1 (dueño). **Dónde:** web, ficha de la orden.
- **Pasos:** mirar las líneas y los totales.
- **Esperado:** distintivo **Con líneas por confirmar**, columna **Por confirmar** en las líneas, «Por confirmar: $X (no está en el total)» junto a los totales y el bloque **Por confirmar** con cada producto, su cantidad, su importe y los botones **Confirmar** y **Descartar**.
- **Efectos:** ninguno.

#### T9-04 — Confirmar una parte (la orden aún no se recolecta)
- **Quién:** V1 (dueño) o O1 (`sales.modify`). **Dónde:** web, ficha › bloque Por confirmar › **Confirmar**.
- **Pasos:** 1) Confirmar 2 de PROD-A1. 2) Con PROD-A2 (10 por confirmar) en un producto con existencia baja, confirmar más de lo disponible. 3) Repetir marcando «Si no alcanza el inventario, dejar en backorder lo que falte».
- **Esperado:** «Se confirmaron 2 de {SKU}.»; la misma línea sube y **reserva** lo confirmado; sin inventario suficiente 409 «No alcanza el inventario de {SKU} para subir la cantidad: …» y, con la casilla, lo que falta queda en **backorder**.
- **Efectos:** **Inventario:** Reservado sube exactamente lo confirmado. **Backorders:** lo faltante aparece en la pestaña Backorders. El precio es el que ya tenía la línea.

#### T9-05 — Confirmar cuando ya se recolectó algo
- **Quién:** A1 y luego V1 u O1. **Dónde:** web.
- **Pasos:** 1) A1 recolecta y despacha lo confirmado de la orden (parcial). 2) V1/O1 confirma lo que quedaba por confirmar.
- **Esperado:** nace una **orden de adición** solicitada con lo confirmado, con el mismo precio; la orden madre no se toca; la adición sale en la lista **Adiciones** de la ficha.
- **Efectos:** la adición reserva inventario y se recolecta aparte; nada del almacén de la orden madre se reabre.

#### T9-06 — Descartar
- **Quién:** V1 (dueño). **Dónde:** web, bloque Por confirmar › **Descartar**.
- **Pasos:** 1) Descartar sin motivo. 2) Descartar con un motivo de más de 300 caracteres. 3) Descartar con un motivo corto.
- **Esperado:** «Indique el motivo para descartar lo que estaba por confirmar.» (400); «El motivo del descarte no puede pasar de 300 caracteres.» (400); con motivo «Se descartaron {n} de {SKU}.» y la bitácora «… descartó {N} de {SKU} que estaba por confirmar. Motivo: …». Una línea toda por confirmar descartada entera queda **quitada**.
- **Efectos:** **no toca inventario**; el total no cambia.

#### T9-07 — El estatus de la orden mientras queda algo por confirmar
- **Quién:** A1, V1. **Dónde:** web, ficha y Recolección y empaque.
- **Pasos:** 1) Despachar todo lo confirmado. 2) Mirar el estatus. 3) Confirmar o descartar lo último que quedaba por confirmar.
- **Esperado:** mientras quede algo por confirmar la orden **no queda «Despachada»**: sigue Parcial (o Solicitada) con su distintivo y **no aparece en el tablero del almacén** si no tiene nada reservado; al resolver lo último pasa a **Despachada** con el comentario «Se resolvió lo que estaba por confirmar.»
- **Efectos:** la factura solo lleva lo confirmado.

#### T9-08 — Celular: armar y resolver
- **Quién:** V1. **Dónde:** celular, carrito; luego Mis pedidos.
- **Pasos:** 1) En el carrito tocar **Confirmar parcial**. 2) En una línea escribir **Por confirmar**. 3) Mirar «Confirmado: N» y «Por confirmar: $X». 4) Enviar. 5) En Mis pedidos abrir la orden y **Confirmar** una parte (con «Si no alcanza el inventario, dejar en backorder lo que falte») y **Descartar** otra con motivo. 6) Apagar con **Confirmar todo el pedido** en otro borrador.
- **Esperado:** el carrito dice «Se envía lo confirmado…»; Mis pedidos muestra el distintivo y el detalle trae el bloque **Por confirmar** con **Confirmar** y **Descartar**; al apagar el modo, lo por confirmar se borra y el pedido vuelve a ir completo. Sin señal: «Sin señal».
- **Efectos:** igual que T9-02, T9-04 y T9-06.

#### T9-09 — Validaciones al armar
- **Quién:** V1. **Dónde:** web o celular, carrito con Confirmar parcial.
- **Pasos:** 1) Poner todo por confirmar. 2) Poner más por confirmar que la cantidad. 3) Poner 2.5 decimales de más (por ejemplo 0.0005). 4) En PROD-PAQ6 poner 4 por confirmar.
- **Esperado:** 1) «Todo el pedido está por confirmar: confirme al menos un producto para enviarlo.» 2) «Lo por confirmar no puede ser negativo ni pasar de la cantidad del producto.» 3) «Lo por confirmar admite como máximo 3 decimales.» 4) «Lo por confirmar también va en múltiplos del paquete.» En todos Siguiente/Enviar no avanza.
- **Efectos:** ninguno.

### Bloque T10 — Editar y borrar mis pedidos desde el celular (requerimiento 10)

Manual: [48 §10](manual/48-pedido-guiado.md). Preparación: V1 con un borrador con productos, un borrador vacío, un pedido solicitado, uno recolectado (A1 lo recolectó) y uno con un cambio esperando aprobación.

#### T10-01 — Qué botones salen
- **Quién:** V1. **Dónde:** celular, Pedidos › **Mis pedidos**.
- **Pasos:** mirar la fila de cada pedido.
- **Esperado:** Borrador → **Editar** y **Borrar**; Solicitado → **Cambiar** y **Borrar**; Solicitado con un cambio por aprobar → solo **Borrar** y la fila dice «Tiene un cambio esperando aprobación: se puede cambiar cuando lo decidan.»; Despachado en parte o despachado → ninguno y «Ya se recolectó en el almacén: no se puede cambiar ni borrar.»; Cancelado → ninguno.
- **Efectos:** ninguno.

#### T10-02 — Borrar un borrador
- **Quién:** V1. **Dónde:** celular, Mis pedidos.
- **Pasos:** 1) **Borrar** el borrador **vacío** y confirmar. 2) **Borrar** el borrador **con productos**.
- **Esperado:** pide «¿Borrar el borrador OV-…?» con el texto de lo que va a pasar y **Sí, borrar el borrador** / **No, volver**; el vacío «Se borró el borrador OV-….»; el que tenía productos «Se descartó el borrador OV-…: queda en «Cancelados».» (queda Cancelada con el comentario «Borrador descartado por el vendedor desde la app.»).
- **Efectos:** ninguno llega al almacén; no se reservó nada.

#### T10-03 — Borrar un pedido solicitado (se cancela)
- **Quién:** V1. **Dónde:** celular, Mis pedidos › pedido solicitado con inventario reservado › **Borrar**.
- **Pasos:** anotar Disponible y Reservado de los productos; **Borrar** › «¿Borrar el pedido OV-…?» › **Sí, cancelar el pedido**.
- **Esperado:** «Se canceló el pedido OV-… y se liberó el inventario.»; queda en «Cancelados».
- **Efectos:** **Inventario:** se libera **exactamente** lo reservado (Reservado baja, Disponible sube lo mismo). **Backorders:** el backorder de esa orden se borra. **Recolección y empaque:** la orden ya no aparece. **Avisos:** sale el aviso «Orden de venta cancelada». **Web:** estatus Cancelada, historial «Pedido cancelado por el vendedor desde la app, antes de recolectarse.» **Análisis de ventas:** deja de contarse. **Cobros:** si tenía un cambio de término o autorización pendiente, se retira.

#### T10-04 — Cambiar un pedido solicitado
- **Quién:** V1. **Dónde:** celular, Mis pedidos › **Cambiar** («Cambiar el pedido OV-…»).
- **Pasos:** 1) Bajar la cantidad de un producto con **−**. 2) **Quitar** otro. 3) Cambiar la **Entrega**. 4) Dejar vacío **¿Quién lo pidió en el cliente?** y **Motivo del cambio** y guardar. 5) Llenar «¿Quién lo pidió en el cliente?», «¿Cómo lo pidió?» y el motivo, y **Guardar cambios**.
- **Esperado:** sin quién ni motivo la app no deja guardar («Escriba quién lo pidió en el cliente.», «Escriba el motivo del cambio.»; por el API 400 «Indique quién autorizó el cambio en el cliente.» / «Indique el motivo de la modificación.»); con todo «Se guardó el cambio del pedido OV-….»; **Quitar** se deshace con **Volver a pedir**; si no cambió nada: «No cambió nada: cambie una cantidad, quite un producto o cambie la entrega.»
- **Efectos:** **Inventario:** se libera la diferencia de lo que bajó o quitó. **Web:** queda una **modificación** en el historial de la orden con quién autorizó, cómo y el motivo, a nombre de V1; el total se recalcula. Subir una cantidad reserva lo que haya y, si falta, sale el mensaje del servidor con el botón **Dejar lo que falte en backorder**.

#### T10-05 — Cambio que necesita aprobación
- **Quién:** V1; luego O1/S1. **Dónde:** celular; web.
- **Pasos:** hacer un cambio de un pedido de una compañía/cliente que pida segunda aprobación; guardar.
- **Esperado:** «El cambio del pedido OV-… quedó esperando aprobación: se aplica cuando lo aprueben.»; la fila de Mis pedidos queda solo con **Borrar** y el texto de T10-01; al aprobar en la web el cambio se aplica.
- **Efectos:** mientras espera no se puede cambiar otra vez (409 «El pedido tiene un cambio esperando aprobación: espere la decisión antes de cambiarlo otra vez.»).

#### T10-06 — Pedido ya recolectado
- **Quién:** A1; luego V1. **Dónde:** web; celular.
- **Pasos:** A1 recolecta o despacha algo del pedido; V1 actualiza Mis pedidos.
- **Esperado:** la fila dice «Ya se recolectó en el almacén: no se puede cambiar ni borrar.» y no trae botones; el cambio lo hace la oficina de ventas en la web (Modificar).
- **Efectos:** ninguno.

#### T10-07 — Un pedido que no es mío
- **Quién:** V1b. **Dónde:** celular, Mis pedidos.
- **Pasos:** mirar la lista de V1b; (equipo técnico: intentar `own-delete` de un pedido de V1 con la sesión de V1b).
- **Esperado:** V1b **no ve** los pedidos de V1; por el API: 403 «Solo puede cambiar o borrar los pedidos que usted tomó.»
- **Efectos:** ninguno.

#### T10-08 — Sin señal
- **Quién:** V1. **Dónde:** celular en modo avión, Mis pedidos.
- **Pasos:** mirar los botones y el aviso de arriba.
- **Esperado:** los botones se apagan y arriba sale «Sin señal: para cambiar o borrar un pedido hace falta conexión.» (no hay cola: se hace cuando vuelva la señal).
- **Efectos:** ninguno.

#### T10-09 — (Con dos personas) El almacén recolecta mientras se edita
- **Quién:** V1 en el celular y A1 en la web. **Dónde:** Mis pedidos › Cambiar; Recolección y empaque.
- **Pasos:** V1 abre «Cambiar el pedido» y no guarda; A1 recolecta; V1 pulsa **Guardar cambios**.
- **Esperado:** 422 «El pedido ya se recolectó en el almacén: ya no lo puede cambiar ni borrar. Si hace falta un cambio, pídaselo a la oficina de ventas.» (el servidor nunca reabre un empaque ni deshace una recolección).
- **Efectos:** la recolección de A1 sigue intacta.

#### T10-10 — Paquete en el cambio
- **Quién:** V1. **Dónde:** celular, Cambiar un pedido con PROD-PAQ6 (12).
- **Pasos:** tocar **−** repetidamente; luego **Quitar** y **Volver a pedir**.
- **Esperado:** dice «Paquete de 6» y **−/+** van de paquete en paquete; **nunca baja de un paquete** (para sacarlo se usa **Quitar**).
- **Efectos:** ninguno.

### Bloque T11 — Medio del pedido (requerimiento 11)

Manual: [48](manual/48-pedido-guiado.md) (Medio del pedido).

#### T11-01 — En el celular
- **Quién:** V1. **Dónde:** celular, Nuevo pedido › paso **Entrega**.
- **Pasos:** 1) Mirar «Medio del pedido». 2) Tocar «Llamada telefónica». 3) Tocarlo otra vez. 4) Escogerlo de nuevo y enviar el pedido.
- **Esperado:** vienen los chips «Visita presencial» (escogido por omisión en la app), «Llamada telefónica», «Mensaje de texto / WhatsApp», «Correo» y «Otro»; tocar el escogido **lo quita**; es opcional.
- **Efectos:** en la web la ficha de la orden dice **Medio del pedido: Llamada telefónica** y el historial lo registra como un cambio más.

#### T11-02 — En la web
- **Quién:** V1. **Dónde:** web, Nueva orden › paso **Entrega**.
- **Pasos:** mirar el campo y escoger «Correo».
- **Esperado:** en la web **no viene ninguno** escogido; con «Correo» la ficha lo muestra.
- **Efectos:** el PDF (T13-01) lo muestra en «Datos de la venta».

#### T11-03 — Se conserva en adiciones y modificaciones
- **Quién:** O1. **Dónde:** web, modificar una orden con medio «Llamada telefónica».
- **Pasos:** modificar una cantidad y guardar; mirar la ficha.
- **Esperado:** el medio sigue igual.
- **Efectos:** una orden de adición hereda el de la orden.

#### T11-04 — Un pedido por teléfono sin visita en el informe del día
- **Quién:** V1; luego S1. **Dónde:** celular/web.
- **Pasos:** tomar un pedido con medio «Llamada telefónica» sin visita a ese cliente ese día; mirar el informe del día.
- **Esperado:** en **Pedidos del día** sale «Sin visita»; en la web, en **Órdenes del día**, el cliente sale con «Llamada telefónica».
- **Efectos:** se cuenta en «Órdenes» y «Ventas» del resumen pero no en una visita.

#### T11-05 — Pedido sin conexión y orden vieja
- **Quién:** V1. **Dónde:** celular sin señal; web.
- **Pasos:** 1) Tomar un pedido sin conexión con «Correo» y subirlo. 2) Abrir una orden **anterior** a esta función.
- **Esperado:** el medio viaja con el pedido y aparece en la ficha; las órdenes viejas no traen medio («—» en el PDF), no se rellenan.
- **Efectos:** ninguno.

### Bloque T12 — Duración de las visitas (requerimiento 12)

Manual: [68 §3.11, §4.6 y §5.4–5.5](manual/68-ruta-del-vendedor.md). Preparación: una jornada con GPS en la calle (o visitas «Llegué a un cliente»).

#### T12-01 — Duración medida
- **Quién:** V1. **Dónde:** celular, Ruta de visitas.
- **Pasos:** 1) Iniciar jornada. 2) **Llegué a un cliente** (CLI-A). 3) Esperar unos minutos. 4) **Marcar salida**.
- **Esperado:** la tarjeta muestra «Duración: N min» con el origen **Medida**.
- **Efectos:** el informe del día y la web muestran la misma duración y el mismo origen.

#### T12-02 — Duración estimada
- **Quién:** V1. **Dónde:** celular.
- **Pasos:** llegar a CLI-B y **no** marcar la salida; llegar a otro cliente; terminar la jornada.
- **Esperado:** la visita sin salida muestra duración con el origen **Estimada** (sin camino: la hora de llegada de la siguiente visita o el cierre de la jornada; con camino, el último punto cerca del cliente). Una visita sin salida y sin con qué estimar no muestra duración.
- **Efectos:** la web la marca como estimada («Salida estimada» en Excel).

#### T12-03 — Corregir horas
- **Quién:** V1. **Dónde:** celular, tarjeta de la visita › **Corregir horas** (hoja «Corregir fecha y horas»).
- **Pasos:** 1) Mirar la hoja. 2) Cambiar **Hora de llegada** con el ícono del reloj. 3) Poner una **Hora de salida** anterior a la llegada. 4) Poner una llegada futura. 5) Poner una visita de más de 24 horas. 6) Corregir bien y **Guardar horas**.
- **Esperado:** la hoja llega **llena** (Fecha de la visita con calendario, Hora de llegada y Hora de salida con reloj; la salida vacía si sigue abierta); 3) «La hora de salida no puede ser anterior a la llegada.»; 4) «La llegada y la salida no pueden ser futuras.»; 5) «Una visita puede durar a lo sumo 24 horas: revisa la fecha y las horas.»; 6) «Horas de la visita corregidas.» y la duración pasa a **Ajustada a mano**.
- **Efectos:** el antes y el después quedan en la bitácora; la duración nueva sale en el informe del día y en la web.

#### T12-04 — Las tarjetas y el detalle en la web
- **Quién:** S1. **Dónde:** web, Análisis de ventas › **Ruta del vendedor**.
- **Pasos:** 1) Mirar las tarjetas del período. 2) Mirar la tabla Jornadas. 3) Abrir el detalle de la jornada. 4) Exportar el Excel.
- **Esperado:** tarjetas **Promedio por visita**, **Visitas con venta**, **Visitas sin venta** (además de «Tiempo en visitas»); en la tabla Jornadas las columnas Promedio por visita, Con venta y Sin venta; en el detalle cada visita trae Duración, Origen de la duración (Medida, Estimada o Ajustada a mano), Órdenes («Sin venta» si no hubo) y Pedidos. El Excel lleva «Visitas con venta», «Visitas sin venta», «Min promedio por visita» y, en «Visitas del período», «Origen de la duración» y «Pedidos».
- **Efectos:** los pedidos de cada visita coinciden con los de T12-05.

#### T12-05 — El pedido queda ligado a la visita
- **Quién:** V1. **Dónde:** celular.
- **Pasos:** 1) Con la visita a CLI-A **abierta**, tomar un pedido de CLI-A. 2) Tomar un pedido de un cliente sin visita. 3) Mirar la visita y el informe.
- **Esperado:** el pedido de CLI-A queda **ligado a la visita** (la que sigue abierta, o si no la más reciente de ese cliente ese día) y la visita cuenta como **con venta**; el otro queda «Sin visita».
- **Efectos:** Ruta del vendedor muestra Con venta / Sin venta y la duración por pedido; el informe del día (T1-09) coincide.

#### T12-06 — Cambiar el día de una visita sin rastreo
- **Quién:** V1. **Dónde:** celular, Corregir horas de una visita **sin rastreo**.
- **Pasos:** cambiar la **Fecha de la visita** a ayer; luego, en una visita **con** rastreo, mover la llegada fuera de la jornada.
- **Esperado:** la visita sin rastreo pasa a la jornada «Sin rastreo» de ese día; en una jornada con rastreo la llegada tiene que caer dentro de la jornada (si no, el servidor lo rechaza).
- **Efectos:** el informe del día de ayer incluye la visita.

### Bloque T13 — PDF de la orden de venta (requerimiento 13)

Manual: [77](manual/77-pdf-de-la-orden-de-venta.md). Requiere el APK nuevo (0.5). Preparación: una orden solicitada de CLI-A con PROD-A1 ajustado a 9.00, una oferta, medio de pedido y término de pago.

#### T13-01 — Ver el PDF y revisar su contenido
- **Quién:** V1 (`sales.view`). **Dónde:** celular, Mis pedidos › tocar la orden › **Ver PDF**.
- **Pasos:** abrir el PDF y compararlo con la ficha de la orden en la web.
- **Esperado:** se abre en el visor del teléfono («Preparando el PDF…» mientras baja). Lleva: encabezado con el logo, nombre, dirección y teléfono de la compañía, «ORDEN DE VENTA», número OV-#####, fecha y fecha requerida; cliente con su código (y dirección y teléfono si la persona tiene `clients.read`); «Entregar a:» o «Recoge en el almacén:»; vendedor, **medio del pedido**, forma de pago y término de pago; líneas con #, SKU, producto, **tipo de precio** (Oferta, Precio especial, Precio de cadena; el regular sin etiqueta), cantidad, precio e importe; subtotal, cargo de envío, impuesto por componente (IVU estatal y municipal) y total; notas; pie con compañía, número y «Página X de Y».
- **Efectos:** los montos son **los mismos que la ficha** (no se recalcula nada); **no** salen datos internos (reservado, backorder, costos, márgenes, nombre de la lista de precios, quién autorizó); las líneas quitadas por una modificación no salen; el precio ajustado a 9.00 sale tal cual.

#### T13-02 — Compartir
- **Quién:** V1. **Dónde:** celular, Mis pedidos › orden › **Compartir PDF**.
- **Pasos:** compartir a su propio WhatsApp o a su Drive personal.
- **Esperado:** se abre la hoja de compartir del sistema con el título «Orden OV-#####»; el archivo se llama `OV-#####.pdf` y pesa unos 50 KB.
- **Efectos:** ninguno (no se manda nada a clientes reales).

#### T13-03 — Borrador y cancelada
- **Quién:** V1. **Dónde:** celular, Mis pedidos.
- **Pasos:** 1) Abrir el PDF de un borrador que espera autorización. 2) Abrir el PDF de una orden cancelada.
- **Esperado:** el borrador sale con la marca **BORRADOR** y «Esta orden es un borrador: todavía no se ha enviado.»; la cancelada con **CANCELADA** y «Esta orden se canceló.» (Un borrador normal se sigue en el pedido y no abre el detalle.)
- **Efectos:** ninguno.

#### T13-04 — Idioma
- **Quién:** V1. **Dónde:** celular, Perfil › idioma inglés.
- **Pasos:** cambiar a inglés y volver a tocar **View PDF**.
- **Esperado:** las etiquetas del documento salen en inglés; los nombres de productos y clientes salen como están guardados.
- **Efectos:** volver el idioma a español después.

#### T13-05 — Sin señal
- **Quién:** V1. **Dónde:** celular en modo avión, detalle de la orden.
- **Pasos:** mirar los botones.
- **Esperado:** **Ver PDF** y **Compartir PDF** apagados con «El PDF se prepara en el servidor: necesita señal.» Un pedido guardado sin conexión todavía no tiene PDF (primero se envía).
- **Efectos:** ninguno.

#### T13-06 — Datos vigentes
- **Quién:** V1; O1. **Dónde:** web (modificar) y celular (volver a abrir).
- **Pasos:** O1 modifica la cantidad de una línea; V1 vuelve a tocar **Ver PDF**; luego una orden con una línea toda **por confirmar**.
- **Esperado:** cada toque baja el PDF de nuevo con lo vigente; la línea toda por confirmar **no** aparece.
- **Efectos:** los totales coinciden con la ficha.

#### T13-07 — Orden larga y logo
- **Quién:** V1; ADM. **Dónde:** celular; Ajustes → Marca.
- **Pasos:** 1) Hacer una orden de 30 o más líneas y abrir el PDF. 2) Revisar el logo; subir un logo SVG y volver a abrir.
- **Esperado:** la orden larga se parte en páginas con el encabezado de la tabla repetido y los totales y notas al final; el logo en PNG/JPG/WebP sale; un SVG no se dibuja.
- **Efectos:** restaurar el logo original.

#### T13-08 — Quién puede ver el PDF
- **Quién:** V1b; O1. **Dónde:** celular/web.
- **Pasos:** V1b intenta ver la orden de V1; O1 baja el PDF por la web si existe el acceso.
- **Esperado:** el PDF tiene el **mismo acceso que el detalle de la orden**: V1b no ve la orden de V1 («No se encontró la orden o ya no tiene acceso a ella.», 404); sin `sales.view` «No tiene permiso para ver esta orden.» (403).
- **Efectos:** ninguno.

### Bloque T14 — Frecuencia de compra (requerimiento 14)

Manual: [68 §4.7 y §5.6](manual/68-ruta-del-vendedor.md). Preparación: CLI-C con 3 o más compras en días distintos; un cliente con una sola compra; uno sin compras. Anotar las fechas de las compras de CLI-C.

#### T14-01 — La pestaña en Análisis de ventas
- **Quién:** S1 (`sales.analysis.view`). **Dónde:** web, Análisis de ventas › **Frecuencia de compra** (Purchase frequency).
- **Pasos:** 1) Entrar (Ventana 6 meses por omisión). 2) Cambiar a 3 y a 12 meses. 3) Filtrar por Ruta. 4) Buscar CLI-C por código o nombre. 5) Exportar CSV, PDF y Excel.
- **Esperado:** tarjetas «Clientes con compras», «Con promedio», «Ya les toca comprar» y «Total comprado (sin IVU)»; columnas Código, Cliente, Ruta, Compras, **Promedio entre compras** («Cada N días» o «Sin datos suficientes»), **Última compra**, **Días desde la última compra** (con **Ya le toca** si lleva más días que su promedio), Total comprado y **De dónde salen**; los que llevan más días sin comprar salen primero; la ventana cambia las compras y el promedio.
- **Efectos:** en la URL se guardan `?tab=frequency&months=`.

#### T14-02 — El cálculo es correcto
- **Quién:** S1. **Dónde:** web, fila de CLI-C.
- **Pasos:** con las fechas anotadas de las compras, calcular a mano: promedio = (días entre la primera y la última compra de la ventana) ÷ (compras − 1), contando **días distintos**.
- **Esperado:** el promedio de la pantalla coincide; **dos pedidos el mismo día cuentan como un día**; un cliente con una sola compra o con compras en un solo día dice **Sin datos suficientes** («Hace falta que haya comprado en al menos dos días distintos de la ventana.»); **no** cuentan borradores ni canceladas ni las adiciones como compra aparte; el monto es subtotal + envío, **sin IVU**.
- **Efectos:** «Días desde la última compra» cuenta desde la última compra de **cualquier** fecha hasta hoy.

#### T14-03 — Una compra nueva mueve la frecuencia
- **Quién:** V1 (hace el pedido); S1 (mira). **Dónde:** celular/web.
- **Pasos:** 1) Anotar los números de CLI-C. 2) V1 solicita un pedido a CLI-C. 3) S1 vuelve a mirar la fila (con la misma ventana).
- **Esperado:** «Última compra» = hoy, «Días desde la última compra» = 0, una compra más, y el promedio se recalcula; **Ya le toca** desaparece.
- **Efectos:** cancelar el pedido y comprobar que **deja de contarse**.

#### T14-04 — El panel en la ficha del cliente
- **Quién:** V1 (`sales.view`); S1. **Dónde:** web, Clientes y contratos › ficha de CLI-C › **Frecuencia de compra**.
- **Pasos:** mirar el panel y cambiar el selector de 3, 6 y 12 meses.
- **Esperado:** panel solo informativo con el mismo selector; los números coinciden con la pestaña de Análisis de ventas; es un dato **del cliente**: cuenta las órdenes de **cualquier** vendedor (no muestra las órdenes ajenas, solo los totales).
- **Efectos:** ninguno.

#### T14-05 — En el formulario de la visita (celular)
- **Quién:** V1. **Dónde:** celular, formulario de una visita a CLI-C / al cliente con una compra / al cliente sin compras.
- **Pasos:** tocar los chips **3 / 6 / 12 meses**.
- **Esperado:** «Compra cada N días · última hace N días», «Sin datos suficientes» o «No ha comprado todavía» según el cliente y la ventana.
- **Efectos:** los números coinciden con la web (T14-01).

#### T14-06 — En el informe del supervisor
- **Quién:** S1. **Dónde:** web, detalle de un informe de visitas, sección 3.
- **Pasos:** mirar la columna de frecuencia de compra.
- **Esperado:** cada visita muestra la frecuencia del cliente en la ventana con que se pidió el informe (3/6/12).
- **Efectos:** igual que T14-05.

#### T14-07 — (Opcional) Historial importado y alcance por vendedor
- **Quién:** S1; un rol con `sales.analysis.view` pero sin `sales.viewall`. **Dónde:** web.
- **Pasos:** 1) Mirar «De dónde salen» de un cliente con historial. 2) Entrar con el rol sin `sales.viewall`.
- **Esperado:** «N en Teikem · M del historial» (el historial cuenta solo **antes** de la fecha de corte del análisis y nunca desde el primer pedido en Teikem de ese cliente); quien no tiene `sales.viewall` solo ve **sus clientes** y la pantalla lo avisa.
- **Efectos:** ninguno.

### Bloque T15 — Bilingüe (requerimiento 15)

El detalle por pantalla está en la sección 3 (C-01 a C-06). Aquí van los recorridos.

#### T15-01 — El celular en inglés
- **Quién:** V1. **Dónde:** celular, Perfil › idioma English.
- **Pasos:** recorrer: Nuevo pedido (Productos, Entrega, carrito con Confirmar parcial), Mis pedidos (Editar/Cambiar/Borrar), Ver PDF, Ruta de visitas (Registrar visita, Corregir horas), Informe del día y el formulario de la visita.
- **Esperado:** todo en inglés con los nombres de la sección 0.7 (All, Order medium, Partial confirmation, My orders, Record visit (no GPS), Fix times, Daily report, Submit daily report…), sin textos en español ni claves sueltas (`SALES_ORDER.…`); los mensajes de error del servidor salen en inglés cuando el servidor tiene la traducción.
- **Efectos:** al volver a español no hace falta reiniciar.

#### T15-02 — La web en inglés, sin reiniciar
- **Quién:** S1. **Dónde:** web, selector de idioma.
- **Pasos:** en Informes de visitas, Frecuencia de compra, Pendientes de autorización, Precios especiales, Nueva orden y la ficha de una orden, cambiar es → en y volver.
- **Esperado:** cada pantalla cambia **sin reiniciar** ni perder lo escrito; el resumen narrativo del informe, el PDF del informe y el PDF de la orden salen en el idioma pedido.
- **Efectos:** la preferencia de idioma se recuerda al volver a entrar.

### Bloque T16 — Cada vendedor ve solo sus ventas (tanda 2)

Manual: [18 §32](manual/18-ordenes-de-venta.md). Preparación: V1 y V1b con pedidos propios; O1 que captura un pedido y lo asigna a V1; V1 que captura uno con vendedor V1b.

#### T16-01 — La lista del vendedor
- **Quién:** V1. **Dónde:** web, Ventas › Órdenes de venta.
- **Pasos:** mirar la lista, el total del panel y el filtro **Vendedor**; ordenar; exportar.
- **Esperado:** solo sus órdenes; el filtro **Vendedor** sale **deshabilitado** con su nombre (al pasar el ratón: «Solo ves tus ventas: las que tú capturaste o de las que eres el vendedor.»); Exportar solo trae las suyas.
- **Efectos:** el panel Pulso › Ventas de V1 cuenta solo sus pedidos y su monto.

#### T16-02 — Abrir la orden de otro vendedor
- **Quién:** V1. **Dónde:** web, abrir una orden de V1b (por su número o dirección).
- **Pasos:** intentar abrirla; probar su disponibilidad y la vista previa del correo.
- **Esperado:** 404 «Orden de venta no encontrada.» (igual que una de otra compañía).
- **Efectos:** ninguno.

#### T16-03 — Todo lo demás también se acota
- **Quién:** V1. **Dónde:** web, pestaña **Backorders**, búsqueda global (la paleta), Vistas, indicadores y gráficos de órdenes de venta.
- **Pasos:** buscar por el número de una orden de V1b; mirar Backorders.
- **Esperado:** la paleta solo encuentra las órdenes de V1; Backorders solo las líneas de sus órdenes; las vistas, indicadores y gráficos solo cuentan sus filas.
- **Efectos:** **Pendientes de autorización** ya mostraba al vendedor solo las suyas.

#### T16-04 — Los otros roles ven todo
- **Quién:** O1, S1, A1, ADM. **Dónde:** web, Órdenes de venta.
- **Pasos:** mirar la lista y el filtro Vendedor.
- **Esperado:** ven las órdenes de **todos**; el filtro **Vendedor** deja escoger a cualquier vendedor (la lista sale del análisis de ventas: sin `sales.analysis.view` el filtro no sale).
- **Efectos:** A1 sigue recolectando las órdenes de todos los vendedores.

#### T16-05 — De quién es una orden
- **Quién:** V1, V1b, O1. **Dónde:** web.
- **Pasos:** 1) O1 captura un pedido y escoge como vendedor a V1. 2) V1 captura un pedido y pone como vendedor a V1b. 3) O1 captura un borrador **sin** escoger vendedor. 4) Mirar quién ve cada uno.
- **Esperado:** 1) V1 lo ve. 2) Lo ven **las dos** personas. 3) Es solo de quien lo capturó hasta que se solicita; una orden «Sin vendedor» capturada por la oficina no es de ningún vendedor.
- **Efectos:** ninguno.

### Bloque T17 — Calendario en todas las fechas (tanda 2)

Manual: [01](manual/01-plataforma-y-seguridad.md) (Fecha y hora) y `docs/auditoria-campos-de-fecha-2026-12-15.md`. Regla: todo campo de fecha lleva un **calendario como ícono** (no un botón con la palabra «Calendario») y tocar el campo **vacío** lo abre; además se puede escribir.

#### T17-01 — «Fecha requerida» en el celular
- **Quién:** V1. **Dónde:** celular, Nuevo pedido › paso Entrega › **Fecha requerida (opcional)**.
- **Pasos:** 1) Tocar el campo vacío. 2) Escoger un día. 3) Borrarlo y escribir `2026-12-20`. 4) Tocar el ícono del calendario.
- **Esperado:** el campo vacío abre el calendario del teléfono; el día escogido se escribe en el campo; también se puede escribir «Año-mes-día»; el calendario es un **ícono** dentro o junto al campo.
- **Efectos:** la fecha llega a la orden y sale en el PDF como «fecha requerida».

#### T17-02 — Fechas del informe y de las visitas
- **Quién:** V1. **Dónde:** celular, Informe del día › «Día del informe»; formulario › «Fecha de seguimiento»; Corregir horas › «Fecha de la visita».
- **Pasos:** en cada uno, tocar el campo vacío, el ícono de calendario y escribir la fecha; en las horas, tocar el ícono del reloj y escribir `0930`.
- **Esperado:** todos abren su calendario o reloj, se pueden escribir y validan: la fecha mal escrita da «Escribe la fecha como AAAA-MM-DD o escógela en el calendario.»; el seguimiento solo desde el día de la visita hasta un año después.
- **Efectos:** ninguno.

#### T17-03 — Fechas y horas en la web
- **Quién:** S1. **Dónde:** web, Precios especiales (Desde y Hasta), filtros de Informes de visitas y de Frecuencia, y un campo con fecha y hora.
- **Pasos:** en cada campo, tocar vacío, usar el ícono del calendario y escribir; en un campo con hora, escribir `0930` y, con hora de 12, usar AM/PM.
- **Esperado:** el calendario abre con el ícono o tocando vacío; al completar la fecha el cursor pasa a la **hora**, que se escribe solo con números (`0930` → `09:30`); una hora pegada (`9:30 pm`) se acomoda al formato; si no se entiende, se rechaza; el ícono del reloj abre el selector de hora.
- **Efectos:** la fecha queda con el formato de la compañía.

#### T17-04 — (Opcional) Portal del cliente y aparato de almacén
- **Quién:** ADM o quien tenga acceso. **Dónde:** portal del cliente en el teléfono (nuevo envío, filtros, avisos) y aparato de almacén (vencimiento del lote al recibir y «Otra posición» del conteo).
- **Pasos:** tocar el campo de fecha vacío o el botón con el ícono.
- **Esperado:** portal: calendario con **Hoy**, **Quitar fecha** y **Cancelar**; aparato de almacén: se sigue escribiendo con el teclado o el lector y, al lado, el botón con el ícono abre el calendario; el día queda escrito con el formato de la compañía.
- **Efectos:** ninguno.

---

## 2. Casos de punta a punta

> Se hacen en orden, con el **mismo juego de datos**: un día completo de V1 en la calle, de la visita a la factura. Anote el inventario de PROD-A1, PROD-A2 y PROD-PAQ6 (Disponible y Reservado) al empezar y después de cada pedido.

#### E2E-01 — Mañana: el vendedor sale a la ruta
- **Quién:** V1. **Dónde:** celular.
- **Pasos:** 1) Con el APK nuevo, **Actualizar datos**. 2) **Ruta de visitas** › **Iniciar jornada** (Persígueme) y aceptar el aviso de privacidad. 3) **Llegué a un cliente** (CLI-A). 4) En CLI-B: **Registrar visita (sin GPS)** («Hace 15 min», «Sigo aquí»). 5) **Marcar salida** de CLI-B.
- **Esperado:** jornada abierta; visita a CLI-A con GPS (Origen Manual), visita a CLI-B **Sin rastreo**; duraciones medidas al marcar salida.
- **Efectos:** en la web (S1, Ruta del vendedor) la jornada del día muestra ambas visitas; la de CLI-B sin mapa.

#### E2E-02 — En CLI-A: pedido con foto, Todos, precio ajustado y medio
- **Quién:** V1. **Dónde:** celular, Nuevo pedido (con la visita a CLI-A abierta).
- **Pasos:** 1) Paso Productos: **Todos** activo; ver las fotos y ampliar la de PROD-A1. 2) Agregar 10 de PROD-A1 y bajar su precio a 9.00 (mínimo 8.00). 3) Agregar la oferta del día. 4) Agregar 12 de PROD-PAQ6 (de 6 en 6). 5) **Confirmar parcial**: dejar 4 de PROD-A1 por confirmar. 6) Paso Entrega: «Medio del pedido» «Visita presencial». 7) **Enviar pedido**.
- **Esperado:** etiquetas de tipo de precio (Precio especial, Oferta, Precio regular); «Precio ajustado» en PROD-A1; «Paquete de 6» en PROD-PAQ6; «Confirmado: 6» y «Por confirmar: $…»; el pedido se envía.
- **Efectos:** **Inventario:** PROD-A1 Reservado +6 (no 10); PROD-PAQ6 Reservado +12; la oferta reserva lo suyo. **Total:** con 9.00 × 6 + oferta + paquete, sin IVU/total de lo por confirmar. **Visita:** el pedido queda ligado a la visita de CLI-A (visita «con venta»).

#### E2E-03 — Compartir el PDF y un cambio
- **Quién:** V1. **Dónde:** celular, Mis pedidos.
- **Pasos:** 1) Abrir el pedido de E2E-02 › **Compartir PDF** a un destino propio. 2) **Cambiar** el pedido: bajar PROD-PAQ6 a 6 (un paquete) con **−**, escribir quién lo pidió, «Por teléfono» y el motivo; **Guardar cambios**. 3) Volver a abrir **Ver PDF**.
- **Esperado:** el PDF 1 trae lo enviado con tipo de precio, medio, términos y totales; tras el cambio, el PDF 2 trae 6 de PROD-PAQ6 y los totales nuevos.
- **Efectos:** **Inventario:** PROD-PAQ6 Reservado baja 6. **Web:** modificación en el historial de la orden.

#### E2E-04 — Segundo pedido con término distinto y un pedido por teléfono
- **Quién:** V2 (celular o web), V1 (celular). **Dónde:** celular/web.
- **Pasos:** 1) V2 toma un pedido de CLI-A con **Crédito 60 días** y el motivo. 2) V1 toma por teléfono un pedido de CLI-C con medio «Llamada telefónica» **sin** visita a CLI-C. 3) V1 cierra la jornada: **Terminar jornada**.
- **Esperado:** el de V2 queda pendiente del cambio de término; el de V1 se envía normal.
- **Efectos:** S1 y O1 reciben el aviso «Orden OV-… : cambio de término de pago por aprobar».

#### E2E-05 — Tarde: el informe del día
- **Quién:** V1. **Dónde:** celular, Informe del día.
- **Pasos:** 1) Mirar que las visitas y pedidos están. 2) Contestar cada visita: CLI-A «Tomé orden» ya marcada, CLI-B sin pedido (razón «Evalúa la oferta», seguimiento con fecha, inventario, competencia), una visita con cobro de `250.00`. 3) Confirmar que la frecuencia de compra sale en cada formulario. 4) Si una visita quedó pendiente, **Someter** → hoja → **Ir a la primera** → completarla. 5) **Cierre del día**. 6) **Someter informe del día**.
- **Esperado:** «Informe sometido. Se le avisó a tu supervisor.»; **Ver PDF** del informe.
- **Efectos:** S1 recibe el aviso del informe sometido.

#### E2E-06 — Supervisor, almacén, facturación y análisis
- **Quién:** S1, A1, O1. **Dónde:** web.
- **Pasos:**
  1. **S1 — Informes de visitas:** abrir el informe de V1; comprobar resumen (ventas por término de pago, cobros, barreras, oportunidades de seguimiento), órdenes del día, visitas con duración y frecuencia de compra; **Descargar PDF** y **Exportar a Excel**.
  2. **S1 — Pendientes de autorización:** **Autorizar** el cambio de término de la orden de V2 (comentario «OK»).
  3. **A1 — Recolección y empaque:** recolectar y despachar. Comprobar que de la orden parcial **solo** salen las 6 de PROD-A1 (no las 4 por confirmar) y que la orden de V2 aparece **solo después** de aprobada.
  4. **O1 — Facturación / Procesar entregas:** facturar lo despachado: la factura lleva solo lo confirmado, con 9.00 en PROD-A1 y el término aprobado; el cobro recogido de 250.00 se registra según el flujo de cobros de la compañía.
  5. **V1 (celular):** en Mis pedidos, **Confirmar** las 4 por confirmar que quedaban (o descartar con motivo) y ver que nace una **adición** (porque ya se recolectó algo).
  6. **S1 — Análisis de ventas:** abrir **Frecuencia de compra** (ventana 6) y **Ruta del vendedor** del día.
- **Esperado:** informe, factura y análisis cuadran entre sí.
- **Efectos (cuadre final):**
  - Ventas del resumen del informe = suma de los pedidos del día confirmados (sin lo por confirmar).
  - Inventario: Reservado cuadra con lo pedido menos lo despachado menos lo cancelado; lo despachado bajó la existencia.
  - Factura = lo despachado confirmado, con precios ajustados y término aprobado.
  - Frecuencia de compra de CLI-A y CLI-C: «Última compra» = hoy, una compra más.
  - Ruta del vendedor: visitas con venta (CLI-A) y sin venta (CLI-B) y duraciones; la visita sin rastreo no suma km.

---

## 3. Permisos y roles, idiomas, tema, 360 px y fechas

### 3.1 Matriz de permisos por rol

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
- **Quién:** V1 y V1b. **Pasos:** crear un pedido con cada uno y mirar Mis pedidos de ambos. **Esperado:** cada quien ve únicamente los que **capturó**; el de otra persona nunca aparece (no hay botón para tocarlo).

#### M-04 — Sin permiso no hay botón
- **Quién:** V1. **Pasos:** recorrer la web de V1 y comprobar que **no salen** Análisis de ventas (Informes de visitas, Frecuencia), Precios especiales con ajuste, Autorizar/Rechazar. **Esperado:** el menú y las pestañas esconden lo que no tiene; si se entra por la dirección, la pantalla dice «No tienes permiso para …» (por ejemplo «No tienes permiso para ver el Análisis de ventas.» o «No tienes permiso para revisar los informes de visitas (Revisar informes de visitas).»).

#### M-05 — Módulo apagado
- **Quién:** ADM. **Pasos:** apagar el módulo Órdenes de venta para la compañía de prueba y entrar con V1. **Esperado:** no hay pedidos ni informe; al volver a encenderlo todo vuelve. (Restaurar el módulo al terminar.)

#### M-06 — La plantilla Ventas no cambió permisos ajenos
- **Quién:** ADM. **Pasos:** en **Roles y usuarios** mirar el rol Ventas y otro rol propio de vendedores creado antes del 2026-12-15. **Esperado:** el rol llamado `Sales` no tiene `sales.viewall`; un rol propio de vendedores con otro nombre **sí** lo recibió (se lo quita el administrador si debe ver solo lo suyo).

#### M-07 — Permiso nuevo y roles ya clonados
- **Quién:** ADM. **Pasos:** comprobar que `sales.visitreport.review` está en el rol de S1, O1 y ADM y **no** en V1; que «Revisar informes de visitas» y «Ver las ventas de todos los vendedores» existen en Roles y usuarios. **Esperado:** coincide.

#### M-08 — Avisos solo a quien corresponde
- **Quién:** V1, S1, O1, V2. **Pasos:** someter el informe (V1) y pedir un término distinto (V2); mirar la campana de cada cuenta. **Esperado:** el informe sometido llega a S1 y O1 pero no a V1; el término por aprobar llega a S1 y O1 pero no a V1/V2 como aviso de «por aprobar»; V2 recibe solo la decisión (aprobado/rechazado/caducado).

### 3.2 Checklist por pantalla nueva: idioma, tema, 360 px, sin scroll horizontal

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
- **Quién:** V1, S1. **Pasos:** el PDF de la orden y el PDF del informe en español y en inglés; los tres formatos (CSV, PDF, Excel) de Informes de visitas y Frecuencia de compra. **Esperado:** etiquetas en el idioma pedido, textos sin cortar, acentos y «ñ» correctos, página X de Y.

#### C-06 — Fechas con calendario ícono
- **Quién:** V1, S1. **Pasos:** en cada pantalla de C-01 a C-04 que tenga una fecha o una hora, comprobar: ícono de calendario/reloj (no un botón con la palabra «Calendario»), tocar el campo **vacío** lo abre, se puede escribir, el formato es el de la compañía. **Esperado:** cumple en todas; las excepciones se anotan como hallazgo.

---

## 4. Casos negativos y de borde

> Cada caso dice qué se hace y qué **no** debe pasar. Cuando hay mensaje, es el exacto.

#### N-01 — Paquete incompleto: 2 de 6
- **Pasos:** en la web y en el celular, pedir 2 de PROD-PAQ6 y tratar de avanzar y de enviar.
- **Esperado:** aviso rojo «La cantidad de {SKU} debe ser múltiplo de 6 (paquete de 6 unidades). Por ejemplo: 6, 12, 18.»; **Siguiente y Enviar bloqueados**. Con un pedido sin conexión que se cuele, al subirlo llega como problema del pedido (400): se abre, se corrige la cantidad y se envía de nuevo.

#### N-02 — Precio bajo el mínimo (y por encima de la lista)
- **Pasos:** V1, CLI-A, PROD-A1 a 7.99 y a 10.01.
- **Esperado:** 7.99 → «El precio de {SKU} no puede ser menor que el mínimo permitido para este cliente ($8.00).»; 10.01 → «El precio de {SKU} solo se puede bajar: no puede pasar del precio de lista ($10.00).»; Siguiente bloqueado en ambos. El **precio exacto del mínimo (8.00) sí se acepta**.

#### N-03 — Borrar un pedido ya recolectado
- **Pasos:** A1 recolecta un pedido de V1; V1 intenta borrarlo desde la app (con la lista sin actualizar).
- **Esperado:** si la lista aún mostraba el botón, el servidor responde 422 «El pedido ya se recolectó en el almacén: ya no lo puede cambiar ni borrar. Si hace falta un cambio, pídaselo a la oficina de ventas.»; facturado: «El pedido ya está facturado: ya no lo puede cambiar ni borrar. Si hace falta un cambio, pídaselo a la oficina de ventas.»; cancelado: «El pedido está cancelado: ya no se puede cambiar ni borrar.»

#### N-04 — Borrador esperando autorización por vencido
- **Pasos:** con un cliente con facturas vencidas, enviar un pedido que queda «Pendiente de autorización» y abrirlo en Mis pedidos.
- **Esperado:** solo **Borrar** (no Editar): borrar retira la solicitud y descarta el borrador; si se intenta cambiar: 409 «La orden espera autorización por facturas vencidas: retire la solicitud para editarla o solicitarla.»

#### N-05 — Someter el informe con visitas pendientes
- **Pasos:** dejar una visita sin contestar y someter.
- **Esperado:** hoja «Quedan visitas por completar» con **Ir a la primera**; el informe sigue en Borrador. Un día sin visitas ni pedidos: «Este día no tiene visitas ni pedidos: no hay nada que someter.» (400).

#### N-06 — Visita nueva después de someter
- **Pasos:** someter el día; luego registrar otra visita ese mismo día con **Agregar visita**.
- **Esperado:** se permite registrar la visita y sale como **pendiente** en el informe; pero el informe ya sometido es de solo lectura: cambiar un formulario o corregir horas da 409 «El informe de este día ya se sometió: pide al supervisor que lo reabra para cambiarlo.»

#### N-07 — Volver a someter un día ya sometido
- **Pasos:** (equipo técnico por el API) someter dos veces el mismo día.
- **Esperado:** 409 «El informe de este día ya está sometido.»

#### N-08 — Visita sin señal en el informe
- **Pasos:** en el formulario de una visita poner el celular en modo avión, marcar algo y tratar de salir de la pantalla.
- **Esperado:** el indicador dice «Sin conexión: se guardará al volver la señal»; al salir sale «Lo último que marcaste en esta visita todavía no se guardó. Si sales ahora, se pierde.» con **Quedarme** y **Salir sin guardar**; quedándose y volviendo la señal, se guarda solo (reintenta cada 10 segundos). Abrir el informe, agregar visitas, someter y el PDF **sin señal**: «Sin señal: el informe se arma en el servidor. Inténtalo cuando tengas conexión.»

#### N-09 — Reabrir un informe que no está sometido
- **Pasos:** (equipo técnico) reabrir un informe en Borrador.
- **Esperado:** 409 «Solo se reabre un informe sometido.»; en la web el botón **Reabrir** no sale.

#### N-10 — Borrar una visita con pedido
- **Pasos:** en el formulario de una visita con pedido, **Borrar visita**.
- **Esperado:** pide «¿Borrar esta visita?»; al confirmar, 409 «La visita tiene pedidos ligados: no se puede eliminar.» Una visita sin pedido **sí** se borra (el registro queda inactivo, no se borra de la base).

#### N-11 — Validaciones del formulario de la visita
- **Pasos:** probar monto cobrado `-5` o `1000000`; fecha de seguimiento anterior al día de la visita y más de un año después; inventario `100000`; la misma categoría dos veces (por el API).
- **Esperado:** «El monto cobrado debe ser mayor o igual a 0 y menor de 1,000,000.»; «La fecha de seguimiento no puede ser anterior al día de la visita.»; «La fecha de seguimiento puede ser a lo sumo un año después de la visita.»; «La cantidad del inventario debe ser un número entero entre 0 y 99999.»; «Cada categoría del inventario va una sola vez.»; el error del servidor sale **bajo su pregunta**.

#### N-12 — Confirmar o descartar más de lo que queda
- **Pasos:** en un pedido con 4 por confirmar, confirmar 5; confirmar 0; confirmar con 4 decimales.
- **Esperado:** «Solo quedan 4 por confirmar.»; «Indique una cantidad mayor que cero.»; «La cantidad admite como máximo 3 decimales.»; si otra persona ya lo resolvió: 409 «La línea {N} ({SKU}) no tiene nada por confirmar.»

#### N-13 — Cancelar una orden con algo por confirmar
- **Pasos:** cancelar una orden con líneas por confirmar; luego intentar confirmar.
- **Esperado:** la cancelación libera lo reservado; confirmar o descartar da 422 «La orden está cancelada: lo que estaba por confirmar ya no se confirma ni se descarta.»

#### N-14 — Cerrar con faltante una línea con algo por confirmar
- **Pasos:** O1, en una línea con parte por confirmar, **Cerrar con faltante**.
- **Esperado:** 422 «{SKU} tiene {N} por confirmar: confírmelo o descártelo antes de cerrar la línea.»

#### N-15 — Confirmar parcial con un cliente sin crédito
- **Pasos:** confirmar lo por confirmar de una orden cuyo cliente ya no tiene crédito disponible.
- **Esperado:** 422 por crédito, salvo que quien confirma tenga `orders.credit_override`.

#### N-16 — Aprobar sin permiso o sin motivo
- **Pasos:** V2 intenta aprobar su propia solicitud (por el API o abriendo la cola); S1 rechaza sin motivo; aprobar una solicitud ya resuelta.
- **Esperado:** 403 `Falta el permiso 'sales.payment.approve'.`; 400 «Escriba el motivo del rechazo.»; 409 «La solicitud de autorización ya no está pendiente.»

#### N-17 — Término de pago y vencido a la vez
- **Pasos:** CLI con facturas vencidas; V2 pide un término distinto y solicita.
- **Esperado:** pueden existir **las dos** solicitudes en la cola (tipo Vencido y tipo Término de pago); aprobar la del vencido no aprueba la del término; la del término se pide a nombre del vendedor.

#### N-18 — Modificar una orden con término pendiente
- **Pasos:** O1 modifica la orden pendiente cambiando otra vez el término, luego lo vuelve al del cliente.
- **Esperado:** si cambia el término otra vez la solicitud se **reemplaza**; si vuelve al del cliente, se **retira**.

#### N-19 — Corregir horas: fuera de rango
- **Pasos:** Corregir horas con salida anterior a la llegada, una llegada futura, más de 24 horas, ambas horas vacías (por el API), la visita de otro vendedor.
- **Esperado:** los avisos de T12-03; «Indica la nueva hora de llegada o de salida de la visita.» (400, sin ninguna de las dos); V1b no puede corregir las visitas de V1 (404/400 «La visita indicada no es de este cliente o no es tuya.» cuando se manda con un pedido).

#### N-20 — Registrar visita sin GPS con llegada de más de 24 horas
- **Pasos:** (equipo técnico por el API) llegada de hace 25 horas.
- **Esperado:** 400 «La hora de llegada de una visita sin rastreo puede ser de hasta 24 horas atrás.» (la app solo ofrece Ahora o hace 15, 30 o 60 minutos).

#### N-21 — Frecuencia con otra ventana o con muchos clientes
- **Pasos:** (equipo técnico por el API) ventana de 5 meses; más de 500 clientes; ninguno.
- **Esperado:** 400 «La ventana de la frecuencia de compra debe ser de 3, 6 o 12 meses.»; «Se pueden consultar hasta 500 clientes a la vez.»; «Indica al menos un cliente.»

#### N-22 — Un cliente sin compras y uno con una sola
- **Pasos:** mirar el cliente sin compras y el de una compra en celular y web.
- **Esperado:** sin compras «No ha comprado todavía» en el celular y no sale en la lista de la web (solo salen clientes con alguna compra); con una compra «Sin datos suficientes».

#### N-23 — Orden vieja con piezas sueltas de un producto que ahora es por paquete
- **Pasos:** una orden anterior con 4 piezas de PROD-PAQ6 (se pide antes de marcar la casilla, o ya existente); abrirla, mirar el PDF; luego tratar de cambiar su cantidad.
- **Esperado:** no se bloquea mientras no se cambie la cantidad; al cambiarla (o agregar el producto) exige un múltiplo del paquete.

#### N-24 — Producto sin foto en el PDF y orden sin entrega
- **Pasos:** orden con un producto sin foto y una orden de recogido en almacén; abrir el PDF.
- **Esperado:** no se rompe el documento; sale «Recoge en el almacén:» con el almacén; lo no dicho sale «—».

#### N-25 — Dos personas, el mismo informe
- **Pasos:** abrir el mismo informe del día de V1 en dos teléfonos y guardar distintos valores en la misma visita.
- **Esperado:** gana el último guardado (el formulario reemplaza todo); ningún error raro ni informe duplicado. Anotar lo que ocurra como observación.

#### N-26 — Sin permiso de ubicación
- **Pasos:** negar el permiso de ubicación y tocar **Iniciar jornada**; luego **Registrar visita (sin GPS)**.
- **Esperado:** la jornada con rastreo dice «Sin permiso de ubicación no se puede registrar la jornada. Actívelo en los ajustes del teléfono.»; **Registrar visita (sin GPS)** **sí** funciona sin pedir ubicación.

#### N-27 — Se acaba el inventario al confirmar o cambiar
- **Pasos:** dejar PROD-A2 con 1 de disponible; V1 sube la cantidad de un pedido propio a 5 con **Cambiar**; V1 confirma lo por confirmar de otro pedido.
- **Esperado:** sale el mensaje del servidor «No alcanza el inventario de {SKU}: pedido {n}, disponible {n}, faltante {n}.» (o el equivalente al subir cantidades) y el botón **Dejar lo que falte en backorder** / «Si no alcanza el inventario, dejar en backorder lo que falte»; con la casilla, lo que falta queda en **Backorders**; sin ella, nada cambia.

---

## 5. Hoja de resultados y plantilla de hallazgos

### 5.1 Datos de la corrida

| Campo | Valor |
|---|---|
| Fecha de la corrida | |
| Ambiente (TEST) y versión del web | |
| Versión y código del APK | |
| Quién prueba (nombre y rol) | |
| Dispositivo y versión de Android | |

### 5.2 Hoja de resultados (copiar a una hoja de cálculo)

Llene **Resultado** con `OK` o `FALLA` (o `NO PROBADO`), una **Observación** corta y **Quién** lo probó. Cada FALLA lleva su hallazgo (5.3).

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

### 5.3 Plantilla para reportar un hallazgo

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
Esperado:        (lo que dice el guión o el manual)
Obtenido:        (lo que pasó; el mensaje exacto con su código si salió uno)
Captura:         (archivo; sin datos reales a la vista)
Gravedad:        Alta (bloquea o da un total mal) / Media / Baja (texto o detalle visual)
Quién y cuándo:
```

Gravedad sugerida: **Alta** si un total, una reserva, una factura o un permiso sale mal; **Media** si un mensaje o un botón no corresponde; **Baja** si es un texto, un acento o un detalle visual.

---

## 6. Dudas / no verificado

Cosas que el manual no deja claras, que no se pudieron comprobar leyendo o que el guión supone. Se **aclaran con Luis** o con el equipo técnico antes de dar por válidos los casos que las usan.

1. **Fotos (requerimiento 3) y «Todos» (requerimiento 4) no están descritos en el manual funcional** (capítulo 48 describe la foto del producto en la web y cita el requerimiento solo en las capturas y el commit). El guión los toma del código y de los textos de la interfaz (`SALES_ORDER.PRODUCTS.*` y `salesWizard.products.allTab`) y del mensaje del commit de la tanda 1. Falta confirmar: si en la app la foto también sale en el **carrito** y el **tamaño** exacto del cuadrito.
2. **Tipo de precio en el celular (requerimiento 8):** tampoco hay sección en el manual; los nombres (Oferta, Precio especial, Precio de cadena, Precio regular) salen de los textos de la app. El texto «Precio regular» se muestra como texto, no como chip.
3. **Botón de aprobar el término:** el manual 70 §13 dice «Aprobar»; en la pantalla el botón se llama **«Autorizar»** (`salesAuth.approve.button`; el de rechazar sí es «Rechazar»). Confirmar si el nombre del botón es el definitivo para los cambios de término.
4. **Dónde se escoge el término en la app:** el manual 48 §12 lo describe en la web («debajo de la forma de pago», paso Cliente) y la app tiene el componente `PaymentOptionsPicker` con el aviso de aprobación, pero **no dice en qué paso**. El caso T2-08 dice «donde sale «Forma de pago del cliente»».
5. **Datos de prueba:** no hay un script que cargue los clientes, productos, precios especiales y roles de este guión. Se crean a mano desde las pantallas. Hay un script de datos para el libreto de almacén (`scripts/pruebas/preparar-datos-libreto-almacen.sql`), pero **no** está comprobado que sirva para ventas y rutas.
6. **Historial de compras para la frecuencia (T14):** la frecuencia cuenta días **distintos**. Los pedidos hechos hoy no se pueden fechar atrás, así que para probar «Cada N días» hace falta un cliente con **historial importado de QuickBooks** o con pedidos de días anteriores, o repetir pedidos en varios días. El manual no dice cómo cargar un historial de prueba.
7. **Catálogos del informe (inventario y competencia):** el manual 78 dice que se configuran **por el API** (`sales.analysis.manage`); no hay pantalla. El guión solo prueba los valores de fábrica. Falta confirmar si habrá pantalla.
8. **Quién ve los botones Confirmar/Descartar de lo por confirmar:** el manual dice «el dueño del pedido o quien tenga `sales.modify`» y que otra persona recibe 403, pero no dice si la pantalla **esconde** los botones a quien no puede (por ejemplo A1, que ve todas las órdenes). El guión solo prueba al dueño, a O1/S1 y a V1b (que no ve la orden: 404).
9. **Roles propios de vendedores:** la actualización de la base dio `sales.viewall` a todo rol activo con `sales.view` menos los llamados `Sales`; un rol de vendedores con **otro nombre** ve todas las órdenes hasta que el administrador le quite el permiso. Hay que revisar los roles de los vendedores reales antes de abrirles el acceso (M-06).
10. **Matriz M-01:** los «sí/no» salen de las plantillas de `PermissionCatalog`. No se verificó permiso por permiso en la base de TEST (podría haber diferencias por roles ya clonados). `sales.price` se supone solo del administrador (la plantilla Ventas no lo trae).
11. **Cobros y facturación del cheque recogido (E2E-06 paso 4):** el manual 78 dice que «Cobro recogido» es solo un monto informativo del informe; **no** dice que genere un cobro en Procesar entregas ni en Facturación. El guión pide solo que el monto salga en el informe y que la factura cuadre con lo despachado.
12. **«Reabrir» desde la lista y notificaciones por correo:** el aviso del informe sometido sale solo por la campana (la regla «Ventas: informe de visitas sometido» nace solo con campana); el correo solo si el administrador lo agrega en Reglas de aviso y el dueño lo pide: **no se prueba aquí**.
13. **Ruta de la visita con GPS (T12-01, T12-02, T5-03):** los casos con rastreo real necesitan salir a la calle con el teléfono (permiso «Permitir todo el tiempo» y el aviso de privacidad). No se pueden probar de escritorio.
14. **Sin conexión:** el manual 75 no está en las fuentes de este guión (solo se cita). Los casos sin conexión (T7-07, T8-03, T11-05) se limitan a lo dicho en los capítulos 48, 68 y 78.
15. **Caducidad (T2-09):** requiere cambiar las horas en Ajustes y esperar; se deja como opcional.
16. **Los números de capítulo del manual** (por ejemplo «68 §3.10», «70 §13», «18 §32 y §33») se tomaron de los propios capítulos; si cambian los índices del manual, ajustar los enlaces.
