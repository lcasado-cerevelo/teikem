# Ventas y rutas: plan de los 15 requerimientos (reunión de vendedores, 2026-12-15)

Origen: `Requerimientos_ventas_y_rutas.docx` + informes de ejemplo del cliente (plantilla «INFORME DIARIO DE VENTAS» en Excel y dos informes en PDF).
Todo en `master`. Lo que Luis decidió el 2026-12-15 está marcado **[decidido]**.

## Decisiones del dueño
- **[decidido]** «PLANAS» = «PLANTILLA»: el informe de visitas y la plantilla son el mismo informe.
- **[decidido] Fotos (3):** la foto va en cada fila de producto del pedido (móvil) con opción de ampliarla; el vendedor se la enseña al cliente.
- **[decidido] «Todos» (4):** es la pestaña por omisión, en la app móvil **y en el wizard de la web** (hoy la web siempre deja la primera marca escogida).
- **[decidido] Pedidos parciales (9):** por omisión la orden se confirma **completa**; hay una opción «Confirmar parcial» (excepción) donde el vendedor marca qué líneas quedan «por confirmar». Se procesa lo confirmado; lo pendiente se queda en la misma orden y el vendedor lo confirma después.
- **[decidido] Precio mínimo (7):** por **producto y cliente** (una combinación específica). Se agrega a los precios especiales por cliente: casilla «permitir ajuste» + «precio mínimo». El ajuste es hacia abajo hasta el mínimo (pendiente confirmar si también puede subir).
- **[decidido] Frecuencia de compra (14):** se muestra en (a) la pantalla donde el vendedor llena la visita, (b) el informe final y (c) Análisis de ventas / perfil del cliente. Ventana escogible: **3, 6 o 12 meses**. Indicadores: promedio de días entre compras, fecha de la última compra, días desde esa compra. Se cuentan las órdenes solicitadas no canceladas ni rechazadas (supuesto a confirmar).
- **[decidido]** Al final se arma un **guión de pruebas** que cubre todos los módulos afectados, también los que cambian por cálculo (ver abajo).

## Informe diario de visitas (1, 5, 12, 14): diseño
Principio: el vendedor **toca, no escribe**. Todo lo que el sistema ya sabe se llena solo.

### Lo que se llena solo (de los datos del sistema)
- Fecha, vendedor, ruta, pueblo, farmacia.
- Hora de llegada, de salida y duración (GPS; si no hubo rastreo, queda en blanco y se puede escribir).
- **[decidido]** La fecha, la hora de llegada y la hora de salida **se muestran llenas pero se pueden editar** en el formulario de la visita (por omisión van tal cual, sin tocarlas; el vendedor las corrige solo si hace falta). La duración se recalcula con lo editado y se marca como «ajustada a mano» (la fecha y la hora van con calendario/selector de hora).
- Órdenes ligadas a la visita: productos, cantidades, total, término de pago (COD cheque, Crédito 30…).
- Frecuencia de compra del cliente (3/6/12 meses).
- Lo que se dijo en la última visita (inventario y competencia) como valor inicial: «igual que la última vez».

### Preguntas por visita (cada una es tocar y listo)
1. **¿Qué se hizo?** (varias): Tomé orden · Presenté la oferta · Seguimiento · Recogí cheque/cobro · Envié información (mensaje/correo) · Cierre telefónico · Propuesta enviada.
2. **¿Con quién hablé?** (una): Compradora · Recetario · Piso · Dueño · Encargado · Nadie disponible. Nombre opcional, con los contactos del cliente para escoger.
3. **Si no hubo orden, ¿por qué?** (una): Tiene inventario · No hay espacio · Compra a otro suplidor · Cierre de inventario · Sin persona autorizada · Evalúa la oferta · Volver otro día. Con «Seguimiento» abre un calendario para la **fecha de seguimiento**.
4. **Inventario que tiene la farmacia:** una fila por categoría (Monitores, Tirillas, Lancetas, Lanzadores y las que se configuren) con - / + (como «M4, T25» de la plantilla). Valor inicial = el de la última visita.
5. **Competencia:** marcas para tocar, en dos grupos: *en recetario* y *en piso* (QC, Leader, Cardinal Health, Good Neighbor, Lucky, McPrice…). Lista configurable por la compañía, con «+ otra».
6. **Cobro recogido:** si marcó «Recogí cheque/cobro», solo el monto (opcional).
7. **Nota breve:** opcional (el teclado del celular ya dicta por voz).

Borrador: cada visita se guarda sola como borrador durante el día. Una visita con orden, GPS o llegada sin formulario sale como **pendiente de completar**.

### Informe del día
- **Resumen calculado:** visitas, órdenes, ventas por término de pago (como el resumen de Marilyn), cobros, cierres telefónicos, propuestas enviadas, pueblos recorridos.
- **Órdenes del día** (tabla) y **Visitas y seguimiento** (tabla), igual que la plantilla del cliente.
- **Barreras** (conteo de los «por qué no hubo orden») y **oportunidades de seguimiento** (fechas), lo que Santa Vélez escribe a mano en su resumen ejecutivo.
- Texto narrativo generado con plantilla (sin IA) para quien lo prefiera en PDF/correo.
- **Someter el día** cuando no queden pendientes; avisa al supervisor (vendedor y fecha). El supervisor ve la lista de informes (borrador / sometido) por vendedor y fecha.
- Filtros por pueblos de las rutas del vendedor (principal y alterno), con búsqueda de farmacias fuera de ruta.

## Tandas de trabajo
1. **Tanda 1:** fotos (3), «Todos» en móvil y web (4), tipo de precio en el móvil (8), medio de pedido (11), múltiplos por paquete (6), visita sin GPS (5), bilingüe (15).
2. **Tanda 2 (antes de abrirles el acceso):** un vendedor solo ve SUS ventas en la web (permiso nuevo, pendiente del 2026-12-11), editar/borrar mis pedidos desde el móvil (10, pendiente del 2026-12-11), autorización por término de pago (2), precio mínimo (7), PDF de la orden (13), auditoría de los campos de fecha (pendiente del 2026-12-11).
3. **Tanda 3:** frecuencia de compra (14), duración de visitas (12), informe diario de visitas (1), pedidos parciales (9).

## Guión de pruebas (se construye por tanda y se entrega completo al final)
Debe incluir, además del módulo que se toca, **todo módulo que cambia por consecuencia**:
- **Ventas / pedido:** crear, editar, cancelar, borrar; múltiplos; precio ajustado y mínimo; medio de pedido; parcial; PDF.
- **Inventario y reservas:** la reserva baja al someter, se libera al cancelar/borrar, la parte «por confirmar» no reserva ni procesa hasta confirmarse; backorder.
- **Recolección y empaque:** solo lo confirmado se recolecta; el vendedor no puede modificar lo ya recolectado.
- **Autorizaciones:** término de pago (orden pendiente hasta aprobar), crédito vencido; avisos.
- **Precios y ofertas:** lista, precio especial, cadena, oferta, kit; el tipo de precio que ve el móvil coincide con la web.
- **Facturación / COD / cobros:** término de pago, cheque recogido, totales por término.
- **Rutas, GPS y visitas:** con y sin rastreo, llegada/salida, duración.
- **Análisis de ventas e informes:** informe diario, supervisor, frecuencia de compra (3/6/12), cobertura.
- **Permisos y roles:** el vendedor ve solo lo suyo; supervisor y oficina ven todo; botones según permiso.
- **Idiomas y tema:** español/inglés y claro/oscuro en cada pantalla nueva.
- **Cuentas de prueba:** una por rol (vendedor, supervisor, oficina) y datos de ejemplo para que todos prueben sin tocar datos reales.
