# Ejecución del libreto de Solutions por el API — 2026-12-01

**Libreto:** `docs/pruebas/libreto-solutions-proceso-y-nuevo.md` (15 libretos y anexos).
**Dónde:** API de pruebas `http://localhost:5080` (sin correo), base local `Teikem`, compañía Advance Solutions. Nada contra TEST ni producción, nada de Brevo.
**Cómo:** cada paso se hizo por el API, con el usuario que indica el paso, mandando lo mismo que manda la pantalla (se leyó el código de la web para copiar cada llamada). Los datos quedaron como están: no se limpió nada.
**Qué significa cada marca:** ✔ = comprobado con la respuesta del API o una consulta a la base · ✘ = no coincide con el libreto · P = «a verificar en pantalla» (el resultado es visual; si había acción de fondo, se ejecutó) · NE = no ejecutado.

> **Segunda vuelta (2026-12-02).** Con la tarifa STANDARD/BOX ya cargada en los contratos «PRUEBA-TARIFA-…» se ejecutó lo que había quedado «no probado: sin entrega»: 14.25 a 14.28 y «Unir al envío» de 14.33. Lo de esa vuelta va marcado **[2.ª vuelta]** y está resumido en la sección 7.

> **Lo que se ejecutó y lo que no.** Se ejecutaron 952 llamadas al API entre las dos vueltas (887 + 65); ninguna respondió 5xx. No se abrió ninguna pantalla (la web estaba apagada): todo lo que el libreto describe como texto de pantalla, color, posición de botones, idioma, tema o ancho de 360 px **no está comprobado** y va en la guía de verificación (sección 5). Tampoco se importó nada en QuickBooks ni salió ningún correo.

---

## 1. Resumen

| Libreto | Pasos | ✔ | ✘ | P | NE | Notas |
|---|---|---|---|---|---|---|
| Preparación (P.1–P.6) | 6 | 5 | 1 | 0 | 0 | P.4: no había tasa de IVU |
| 1. Productos e inventario | 24 | 22 | 0 | 2 | 0 | |
| 2. Compras: importar de QuickBooks | 17 | 10 | 0 | 7 | 0 | |
| 3. Recibo | 17 | 10 | 3 | 4 | 0 | almacén «Con acomodo» sin posición de recepción; sin posiciones sugeridas |
| 4. Venta con el asistente | 23 | 17 | 0 | 6 | 0 | |
| 5. Recolección y despacho | 14 | 10 | 0 | 4 | 0 | |
| 6. Facturación y QuickBooks | 23 | 19 | 0 | 3 | 1 | 6.15 es QuickBooks Desktop |
| 7. Análisis de ventas | 19 | 13 | 0 | 5 | 1 | 7.17 no autorizado |
| 8. Correo con la orden | 24 | 16 | 4 | 2 | 2 | el API de pruebas no tiene correo |
| 9. Rutas de venta | 32 | 30 | 1 | 1 | 0 | |
| 10. Cadenas | 24 | 21 | 0 | 3 | 0 | |
| 11. Compras con plantilla y QuickBooks | 30 | 26 | 0 | 3 | 1 | 11.20 es QuickBooks Desktop |
| 12. Precios especiales y ofertas | 24 | 22 | 1 | 1 | 0 | |
| 13. Documentos y exención de IVU | 37 | 35 | 1 | 1 | 0 | |
| 14. Modificaciones de órdenes | 63 | 59 | 2 | 2 | 0 | 14C y «Unir al envío» ejecutados en la 2.ª vuelta |
| 15. Todo encadenado | 35 | 29 | 2 | 2 | 2 | 15.7 y 15.29 son QuickBooks Desktop |
| **Total** | **412** | **344** | **15** | **46** | **7** | 1.ª vuelta: 341 / 14 / 46 / 11 |

**Fotos de productos (encargo aparte):** se subieron **34 de 34** filas de `13-fotos-productos.csv` (con dudosos), con el Administrador de prueba, por `POST /api/v1/products/{publicId}/image`. Ningún SKU del CSV faltó en la base ni faltó archivo. Antes de subirlas, esos 34 productos ya traían foto (se reemplazaron). Quedan **sin foto 7 productos que no están en el CSV**: `00607-3`, `00802-2`, `00804-6`, `121212`, `53310`, `53350`, `979`.

### Cambios de configuración que se hicieron para poder seguir (variantes)

| Qué | Por qué | Cómo quedó |
|---|---|---|
| Se creó la tasa `IVU` (Estatal 10.5 % código `STATE` + Municipal 1 % código `CITY`, desde 2026-01-01) y se puso como tasa por omisión | La compañía no tenía ninguna tasa: guardar productos en un borrador de venta daba 400 «Escoja la tasa por omisión en Impuestos → Reglas.» | **Queda creada y por omisión** |
| Los recibos se abrieron en «Directo a posición» (elegido en el recibo) | El almacén está «Con acomodo» pero su zona de recepción no tiene posiciones: 422 «El almacén no tiene una posición de recepción (zona STAGING); indíquela.» | El almacén no se cambió |
| Se creó el consignatario `PRUEBA-CONSIGNATARIO 1` (dirección inventada) para `PRUEBA-SIN CADENA 1` | Para poder probar la reversa mínima (14B) hace falta una orden con «Entrega» | Queda creado |
| La regla «PRUEBA-correo orden» se guardó con el canal Correo apagado; para ver el Registro se encendió un momento el canal de la aplicación | El API de pruebas no tiene correo y rechaza guardar el canal encendido | Regla apagada |

Los ajustes que el libreto pide cambiar y devolver quedaron devueltos: «La cuota se mide por» = Persona; «Segunda aprobación» = No pide; evidencia del cliente = como la compañía; «Cuándo se factura» = Al despachar; umbrales 30, 15 y 5; «Avisar al cliente» apagado; las tres reglas de aviso apagadas.

---

## 2. Hoja de seguimiento (documentos creados)

### Productos, ofertas y listas
| Letra | Documento | Estado final | Usuario |
|---|---|---|---|
| PA, PB, PC | `PRUEBA-A` (2.00 / 5.00), `PRUEBA-B` (3.00 / 8.00), `PRUEBA-C` (1.00 / 3.00) | Activos. Existencia 98, 49 y 167; reservado 3, 1 y 27 | Administrador |
| PN | `PRUEBA-NUEVO` (con foto) | Existencia 40 | Administrador |
| KIT | Oferta `PRUEBA-OFERTA KIT` con el kit `PRUEBA-KIT1` (12.00) | Vigente | Administrador |
| — | `PRUEBA-TEMPORADA` (4.00 / 10.00) | Existencia 0; período `PRUEBA-TEMPORADA` dado de baja | Administrador |
| — | `PRUEBA-INT-1` (2.00 / 6.00, con foto) | Existencia 88 | Administrador |
| — | Lista `PRUEBA-LISTA GENERAL` (A 10.00, B 14.00) | Vigente | Supervisor |
| — | Precios especiales: cadena A (A 8.00, B 13.00); FARM 1 (A 7.50); FARM 2 (A 7.00 hasta 2026-12-11); INT 1 (INT-1 5.00 hasta 2026-12-31) | Vigentes | Supervisor |
| — | Ofertas `PRUEBA-OFERTA INCL` y `PRUEBA-OFERTA EXCL` | Desactivadas | Supervisor |

### Compras y recibos
| Letra | Documento | Proveedor | Estado final | Usuario |
|---|---|---|---|---|
| Q1 | PO-00001 (PRUEBA-OC-001, 350.00) | PRUEBA-PROVEEDOR 1 | Recibida · «Vino de QuickBooks» | Administrador |
| Q2 | PO-00002 (PRUEBA-OC-002, 220.00) | PRUEBA-PROVEEDOR 2 | Recibida · «Vino de QuickBooks» | Administrador |
| T1 | PO-00003 (PRUEBA-PL-001, 70.00) | PRUEBA-PROVEEDOR 1 | Enviada (sin recibir) · «En QuickBooks» | Administrador |
| T2 | PO-00004 (PRUEBA-PL-005, 8.00) | PRUEBA-PROVEEDOR 1 | Enviada (sin recibir) · «Por pasar» | Administrador |
| PI | PO-00005 (PRUEBA-INT-OC-1, 200.00) | PRUEBA-PROVEEDOR 1 | Recibida · «Exportada, por confirmar» | Administrador |
| R1 | REC-00001 (de PO-00001) | — | Acomodado, todo en la posición PISO | Administrador |
| R2 | REC-00002 (de PO-00002) | — | Acomodado, PISO | Administrador |
| — | REC-00003 (de PO-00005) | — | Acomodado, PISO | Administrador |
| — | Plantilla `PRUEBA-Plantilla compras` | — | Activa | Administrador |

### Órdenes de venta, recolecciones y facturas
| Letra | Orden | Cliente | Estado final | Total | Recolección | Factura | Usuario |
|---|---|---|---|---|---|---|---|
| V1 | OV-00001 | PRUEBA-FARM 1 | Despachada | 46.83 | E1 = EMP-00001 | F1 = FAC-00001 (ya pasada a QuickBooks) | Ventas 1 / Almacén / Administrador |
| V2 | OV-00002 | PRUEBA-FARM 1 | Solicitada (nota `<b>prueba</b>`) | 6.69 | — | — | Ventas 1 |
| V3 | OV-00003 | PRUEBA-FARM 1 | Solicitada | 6.69 | — | — | Ventas 1 |
| V4 | OV-00004 | PRUEBA-SIN CADENA 1 | Solicitada | 3.35 | — | — | Ventas 1 |
| V5 | OV-00005 | PRUEBA-FARM 1 | Solicitada; vendedor Ventas 2, ruta NORTE | 3.35 | — | — | Ventas 1 (formulario) |
| V6 | OV-00006 | PRUEBA-FARM 1 | Borrador | 23.97 | — | — | Supervisor |
| — | OV-00007 | PRUEBA-SIN CADENA 1 | Borrador (13.21: PRUEBA-TEMPORADA + PRUEBA-C) | 13.35 | — | — | Ventas 1 |
| M1 | OV-00008 | PRUEBA-SIN CADENA 1 | Solicitada; C 13, B 1, A 1; modificaciones 1 y 2 aplicadas, 3 y 4 retiradas | 70.25 | — | — | Ventas 1 / Oficina |
| — | OV-00009 | — | No existe: borrador vacío borrado en 14.13 | — | — | — | Ventas 2 |
| — | OV-00010 | PRUEBA-SIN CADENA 1 | Borrador (14.14: PRUEBA-A a 4.00 «precio manual») | 4.46 | — | — | Ventas 1 |
| M2 | OV-00011 | PRUEBA-SIN CADENA 1 | Despachada parcial (recogido): 4 salieron, 2 reservadas | 20.07 | E2a = EMP-00002, E2b = EMP-00003 | — | Ventas 1 / Almacén |
| M2b | OV-00012 | PRUEBA-SIN CADENA 1 | Despachada parcial (entrega): Pedido 3 = Recolectado 2 + Reservado 1; modificación 1 aplicada | 10.04 | EMP-00004 (recolectada; **[2.ª vuelta]** se empacó con el envío ORD-00002 y se reabrió: envío dado de baja), EMP-00005 (deshecha) | — | Ventas 1 / Almacén / Oficina / Administrador |
| M3 | OV-00013 | PRUEBA-SIN CADENA 1 | **[2.ª vuelta]** Despachada y **empacada**; C 3; modificación 1 (reabrió el empaque) aplicada | 10.04 | EMP-00006 (eliminada por la modificación; su envío ORD-00001 dado de baja) · EMP-00012 (empacada, maestra EMP-00012, envío **ORD-00004**) | — | Ventas 1 / Almacén / Administrador |
| — | OV-00021 (adición de OV-00013) **[2.ª vuelta]** | PRUEBA-SIN CADENA 1 | Despachada y empacada, unida al envío de OV-00013 | 3.35 | EMP-00013 (dentro de la maestra EMP-00012, envío ORD-00004) | — | Oficina / Almacén / Administrador |
| M4 | OV-00014 | PRUEBA-SIN CADENA 1 | Despachada | 13.38 | EMP-00007 | — | Ventas 1 / Almacén |
| A4 | OV-00015 (adición de OV-00014) | PRUEBA-SIN CADENA 1 | Despachada | 6.69 | EMP-00008 | — | Oficina / Almacén |
| — | OV-00016 (adición de OV-00001) | PRUEBA-FARM 1 | Despachada | 3.03 | EMP-00009 | F4 = FAC-00002 | Oficina / Almacén / Administrador |
| M5 | OV-00017 | PRUEBA-SIN CADENA 1 | Despachada; C 6; modificación 1 aprobada por el Supervisor, 2 rechazada | 20.07 | EMP-00010 | — | Ventas 1 / Oficina / Supervisor / Almacén |
| M6 | OV-00018 | PRUEBA-FARM 1 | Solicitada; modificaciones 1 (IVU manual) y 2 (quitar IVU manual) | 21.21 | — | — | Ventas 1 / Supervisor |
| M7 | OV-00019 | PRUEBA-FARMACIA 4 | Solicitada, **facturada sin despachar** | 10.04 | — | FAC-00003 | Ventas 1 / Administrador |
| I1 | OV-00020 | PRUEBA-INT 1 | Despachada; 12 unidades; modificación 1 con evidencia | 60.60 | EI = EMP-00011 | FI = FAC-00004 | Ventas 1 / Oficina / Almacén / Administrador |

Envíos de transporte creados en la 2.ª vuelta: ORD-00001, ORD-00002 y ORD-00003 (dados de baja al reabrir sus empaques) y **ORD-00004** (activo, «Sometido», 1 caja de 4 piezas, para PRUEBA-CONSIGNATARIO 1).

Corridas de facturación: #1 (FAC-00001), #2 (FAC-00002), #3 (FAC-00003), #4 (FAC-00004), las cuatro «Aprobada». En «Facturas por pasar a QuickBooks» quedan FAC-00002, FAC-00003 y FAC-00004 (exportadas en archivo, sin confirmar).

### Rutas, cadenas, clientes y reglas
| Dato | Cómo quedó |
|---|---|
| `PRUEBA-RUTA NORTE` | Titular Ventas 1, apoyo Ventas 2; clientes FARM 1 (preferido Ventas 2) y FARM 2; cuota 1,000.00 en diciembre de 2026 |
| `PRUEBA-RUTA SUR` | Titular Supervisor de ventas (por el representante `PRUEBA-REP SUR`) |
| `PRUEBA-RUTA INT` | Titular Ventas 1; cliente INT 1 (preferido Ventas 1) |
| `PRUEBA-CADENA A` | FARM 1, FARM 2, FARM 3 |
| `PRUEBA-CADENA OTRA` | OTRA 1 |
| `PRUEBA-CADENA INT` | INT 1 |
| `PRUEBA-CADENA VACIA` | Desactivada, sin clientes |
| PRUEBA-FARM 1 | Contacto con «Recibe avisos por correo»; exención **estatal** vigente (PRUEBA-E-001, hasta 2026-12-26, «Renovado» por PRUEBA-E-002 hasta 2028-01-05, que no respalda exención); un documento «Otro» subido por el Editor de clientes |
| PRUEBA-FARM 2 | Exención **total** (PRUEBA-T-001, hasta 2027-03-01) |
| PRUEBA-INT 1 | Exención estatal (PRUEBA-INT-E1, hasta 2026-12-21) |
| Reglas de aviso | «PRUEBA-correo orden», «PRUEBA-documento por vencer» y «PRUEBA-precio por vencer», las tres apagadas |

Contadores finales de Productos e inventario: SKUs activos 47 (antes 41), unidades totales 70,342 (antes 69,900), bajo mínimo 3 (igual que antes).

---

## 3. Hallazgos

No hubo ningún error 5xx ni un resultado de cálculo equivocado: los totales, el IVU, las reservas, el inventario, los dos tipos de archivo `.iif` y las conciliaciones del análisis dieron exactamente lo que el libreto espera. Los 15 ✘ (14 de la primera vuelta y el 14.27 de la segunda) se reparten así.

### 3.1 Posible error o asunto del sistema (a decidir)

| # | Paso | Qué se hizo | Respuesta exacta | Qué esperaba el libreto |
|---|---|---|---|---|
| S1 | 3.7 y 15.9 | `POST /receipts/{id}/targets/suggest` en un recibo «Directo a posición» de productos nuevos | 200 `"assigned": 0, "withoutSuggestion": 2` (en 15.9: 0 y 1); `GET …/target-suggestions` devuelve `[]` | «Se asignó posición a 2 línea(s); 0 sin sugerencia.» Para un producto sin existencia ni posición preferida el sistema no propone nada (y el almacén tiene 78 posiciones vacías). Se puso la posición PISO a mano y el recibo confirmó bien. Puede ser el comportamiento buscado; el libreto da por hecho que sí sugiere |
| S2 | 9.4 | Supervisor de ventas: `GET /analytics/attention` | **403** sin mensaje | Que el Supervisor vea en «Necesita tu atención» las filas «Ruta de venta sin titular». Con el Administrador sí salen las dos (código `SALES_ROUTE_NO_PRIMARY`). Al rol «Supervisor de ventas» le falta el permiso de ese panel, o el paso debe hacerlo el Administrador |
| S3 | 14.36 | `PATCH /sales-order-changes/settings {"approvalMode":"ABOVE_AMOUNT"}` sin monto | 400 «Con «Arriba de un monto» (ABOVE_AMOUNT) indique un monto mayor que 0.» | «Con «Sobre un monto» indique un monto mayor que 0.» El mensaje del servidor usa otro nombre para la opción y enseña el código interno |
| S4 | 14.15 (observación) | Oficina (sin `sales.price`) pide la vista previa de un cambio de precio | La vista previa responde 200 **sin ningún bloqueo**; el guardado sí da 403 «Cambiar el precio exige el permiso de precios (sales.price).» | El libreto se cumple (403 al guardar); la vista previa no avisa de que el guardado se va a rechazar |

| S5 | 14C **[2.ª vuelta]** (observación) | Empacar una recolección de venta creando el envío | El envío recibe solo un «número de factura del cliente» con el formato `FAC-0000N` de su propia cuenta (ORD-00001 → FAC-00001 … ORD-00004 → FAC-00004). Es el mismo formato que las facturas de Facturación: el envío ORD-00004 de PRUEBA-SIN CADENA 1 dice FAC-00004, que en Facturación es la factura de PRUEBA-INT 1 | No lo cubre el libreto. Dos numeraciones distintas con el mismo prefijo se pueden confundir |
| S6 | 14C **[2.ª vuelta]** (observación) | `GET /orders` con el Administrador | 403 «El módulo 'LTL_GROUND' no está habilitado para esta compañía.» | Advance Solutions crea envíos al empacar, pero no tiene el módulo de transporte: el envío ORD-00004 no se puede consultar por el API de envíos (su número solo se ve en la recolección y en la orden) |

### 3.2 El libreto está mal o desactualizado

| # | Paso | Qué pasa de verdad | Qué dice el libreto |
|---|---|---|---|
| L1 | 3.14 | Reconfirmar un recibo por API: 422 «El recibo REC-00001 ya fue confirmado; no se puede modificar.» | «El recibo ya está confirmado.» |
| L2 | 8.9 | La vista previa con datos de ejemplo trae un adjunto: `firma-OV-00012.png` | «Sin adjuntos» |
| L3 | 8.18 y 8.21 | En el libreto 8 las órdenes todavía no tienen vendedor (las rutas se crean en el libreto 9), así que «(Vendedor de la orden)» sale **Omitido**: «La orden no tiene un vendedor con usuario activo en la compañía.» (visto con el canal de la aplicación) | Que el del vendedor salga «Enviado» |
| L4 | 12.6 (a) | Con «Desde» hoy y «Hasta» ayer el servidor responde 400 «La fecha «hasta» no puede ser anterior a la fecha «desde».» El mensaje del libreto sale cuando las dos fechas ya pasaron (comprobado: 400 con el texto exacto) | «La fecha «hasta» ya pasó: un precio especial nuevo tiene que valer hoy o después.» |
| L5 | 12.6 (c) | Agregar otra vez `PRUEBA-A` a la cadena **con las mismas fechas** responde 200 y **cambia el precio** (8.00 → 9.00; se devolvió a 8.00). Así lo documenta el manual (cap. 55: «Mismo producto, mismo dueño, mismas fechas: no es un error, cambia el precio»). El 409 «La lista se cruza con…» sale con fechas distintas que se cruzan (comprobado con «Desde» 2026-12-05) | 409 con las mismas fechas |
| L6 | 13.12 | Igual que L4: con «Vale desde» hoy y «Vale hasta» ayer, 400 «La fecha «hasta» no puede ser anterior a la fecha «desde».» El texto «…la exención nacería vencida.» sale con las dos fechas pasadas (comprobado) | «La fecha «hasta» ya pasó: la exención nacería vencida.» |
| L7 | 14B (preparación) | Con «Recogido» las recolecciones **no se pueden deshacer**: `edit-options` las marca «Es un recogido: lo recolectado ya se lo llevó el cliente.» y el mínimo de la línea es 4. La reversa solo existe en órdenes con «Entrega». Con una orden de «Entrega» (OV-00012) los pasos 14.19 a 14.24 salieron exactamente como dice el libreto | «M2 … «Recogido»; no importa el modo de entrega» |
| L8 | 14.32 | Cancelar M4 (ya despachada completa): Oficina recibe 403 (no tiene permiso de cancelar) y el Administrador 422 «Solo se puede cancelar una orden en borrador o solicitada que no se haya despachado.» El mensaje de «adiciones abiertas» no se puede provocar con una orden que ya salió completa | 422 «La orden tiene adiciones abiertas (OV-…): cancélelas o despáchelas antes de cancelar esta.» |
| L9 | 15.24 | El kárdex trae **dos** movimientos «Despacho» de `PRUEBA-INT-1` (−10 y −2: la reserva original y la que agregó la modificación); suman −12 | «Un movimiento «Despacho» … por -12» |
| L12 | 14.27 **[2.ª vuelta]** | Al bajar `PRUEBA-C` de 4 a 3 reabriendo el empaque, la modificación se aplica (200) y el envío ORD-00001 se da de baja, pero la recolección **no vuelve a «Recolectada»: se deshace entera** (EMP-00006 queda «Eliminada», el inventario sube 4 y la orden vuelve a «Solicitada» con 3 reservadas). Es coherente con «una recolección se deshace entera» (14.24): 3 es menos que lo recolectado. La vista previa lo anuncia: «Se reabrió el empaque EMP-00006; se deshizo la recolección EMP-00006 (el almacén vuelve a despachar).» Además la modificación no pide motivo para reabrir (el motivo solo lo exigen «Reabrir el empaque» suelto y «Unir al envío») | «La recolección vuelve de «Empacada» a «Recolectada»; el envío se da de baja.» |
| L10 | 10.18 (observación) | En «Sin cadena» sale también `PRUEBA-INT 1` | Nombra solo a SIN CADENA 1 y FARMACIA 4 |
| L11 | P.2 (observación) | Los roles traen permisos que la tabla H.3 no lista (Supervisor: `clients.update`, `sales.approve_client`; Oficina: `sales.create`, `billing.view`, `billing.consignment.pay`; Almacén: `inventory.manage`, `warehouse.manage` y otros de bodega; Ventas: `sales.cancel`, `sales.return`, `inventory.view`, `clients.create_basic`). Nadie tiene nada de la columna «Lo que NO debe tener» | — |

### 3.3 Condición de la base o del ambiente

| # | Paso | Condición | Efecto |
|---|---|---|---|
| B1 | P.4 | `GET /tax/rates` = `[]` y sin tasa por omisión | Sin tasa no se puede vender nada gravable. Se creó la tasa (ver sección 1) |
| B2 | 3.4 | Almacén ALM-SOLUTIONS en «Con acomodo» con la zona de recepción (STG) sin posiciones | No se puede recibir con acomodo; se recibió «Directo a posición». Todo el inventario de la compañía está en una sola posición, PISO |
| B3 | 8.5, 8.16, 8.18 (por correo), 8.21 | El API de pruebas no tiene correo: guardar una regla con «Enviar por Correo» da 400 «El canal EMAIL todavía no está configurado en Teikem.» | La parte de envío por correo del libreto 8 no se puede ejecutar aquí (ni debe: regla de Brevo) |
| B4 | 14C, parte de 14.33 | En la 1.ª vuelta, sin tarifa: 422 «No hay tarifa vigente para STANDARD/BOX; configure la tarifa en el contrato del cliente antes de confirmar.» | **Resuelto en la 2.ª vuelta**: con el contrato «PRUEBA-TARIFA-…» empacar funciona y se ejecutaron 14.25 a 14.28 y «Unir al envío» |
| B5 | 14.62 (a) | No hay órdenes de venta de otra compañía en la base | Se probó con un identificador inexistente: 404 «Orden de venta no encontrada.» |

---

## 4. Qué quedó sin ejecutar y por qué

| Paso | Motivo |
|---|---|
| 6.15, 11.20, 15.7, 15.29 | Importar el `.iif` en QuickBooks Desktop: paso externo de la oficina. En 15.8 y 15.29 se contestó «Todavía no». En 6.18 **sí** se marcó FAC-00001 como pasada (aunque no hubo importación real) para poder probar 6.18 a 6.20; es una desviación del libreto |
| 7.17 | «Importar de verdad» el historial: el libreto pide autorización; no se hizo |
| 8.19 | Revisar el buzón del dueño: no salió ningún correo |
| 8.21 | El «Omitido» del cliente sin correo solo se ve por el canal Correo |
| ~~14.25–14.28 y «Unir al envío» de 14.33~~ | **Ejecutados en la 2.ª vuelta** (sección 7) |
| 15.22, variante con entrega | I1 (OV-00020) ya se había despachado como «Retiro» en la 1.ª vuelta; la variante «Empacar» de ese paso no se repitió (el empaque quedó probado en 14C) |
| 9.21 «Aplicar», 12.24 inglés, sub-caso de 8.15 (quitar el correo al contacto) | El libreto dice no pulsarlo, o es solo de pantalla |
| Todos los pasos «idioma, tema y 360 px» (1.24, 2.17, 3.17, 4.23, 5.14, 6.23, 7.19, 8.24, 9.32, 10.24, 11.30, 12.24, 13.36, 14.63, 15.35) | Solo se pueden hacer en pantalla |

---

## 5. Guía de verificación para Luis (en pantalla)

Contraseña de todos los usuarios de prueba: la genérica de la sección 1.1 del libreto. Entre paréntesis va el paso del libreto.

### Con el Administrador (`teikem+prueba-admin@cerevelo.com`)

1. **Almacén → Productos e inventario.** Indicadores: «SKUs activos» 47, «Unidades totales» 70,342, «Bajo mínimo» 3. Busca `PRUEBA`: `PRUEBA-A` Total 98 / Reservado 3 / Disponible 95; `PRUEBA-B` 49 / 1 / 48; `PRUEBA-C` 167 / 27 / 140; `PRUEBA-NUEVO` 40 (con miniatura de foto; al pulsarla se amplía); `PRUEBA-INT-1` 88 (con foto); `PRUEBA-TEMPORADA` 0. `PRUEBA-KIT1` **no** debe salir. (1.18, 1.22, 5.12, 15.24)
2. **Fotos:** en la misma lista, que los productos reales tengan miniatura y se vean bien al ampliarlas. Sin foto deben quedar solo `00607-3`, `00802-2`, `00804-6`, `121212`, `53310`, `53350` y `979`.
3. Abre `PRUEBA-A` → «Dónde está (existencia por posición)»: una fila, posición PISO, En mano 98. Abre un producto con movimientos y mira el aviso «Unidad, rastreo y dueño no se pueden cambiar…» y el SKU en gris. (1.6, 1.7)
4. **Contabilidad → Precios y ofertas.** Oferta `PRUEBA-OFERTA KIT` vigente con el kit `PRUEBA-KIT1` a 12.00 (piezas `PRUEBA-A` × 2 y `PRUEBA-B` × 1); en la ventana del kit, «Suma de las piezas a su precio de venta» 18.00 y «Ahorro para el cliente» 6.00. Lista `PRUEBA-LISTA GENERAL` vigente. Con «Ver también los precios especiales» salen las listas «Precio especial — PRUEBA-CADENA A…», «…PRUEBA-FARM 1…», «…PRUEBA-FARM 2…» y «…PRUEBA-INT 1…»; al abrir una, nombre y fechas bloqueados. `PRUEBA-OFERTA INCL` y `PRUEBA-OFERTA EXCL` desactivadas. (1.20, 1.21, 12.14, 12.15)
5. **Contabilidad → Compras.** Cinco órdenes: PO-00001 y PO-00002 «Recibida», Origen «QuickBooks», QuickBooks «Vino de QuickBooks»; PO-00003 «Enviada», «Excel / archivo», «En QuickBooks»; PO-00004 «Enviada», «Por pasar»; PO-00005 «Recibida», «Exportada, por confirmar». Abre PO-00001: notas «Importada de QuickBooks PRUEBA-OC-001.» y la marca `[QB:…]`, dos líneas, todo en solo lectura; «Faltantes» vacío. (2.12–2.14, 11.15, 15.10)
6. En Compras pulsa **«Importar»** con `compras-quickbooks-PRUEBA.csv` y «Revisar» (sin importar): «3 órdenes en el archivo: 0 listas, 1 bloqueadas, 2 ya importadas, 0 omitidas.», la bloqueada con «Falta el producto PRUEBA-NOEXISTE…», y el botón «Descargar lo que falta» baja un archivo que nombra ese producto. Cancela. (2.9, 2.10, 2.15)
7. En Compras pulsa **«QuickBooks»**: en la ventana deben salir PO-00004 (8.00, por pasar) y PO-00005 (200.00, ya exportada); **no** PO-00001, PO-00002 ni PO-00003. Abre la ficha de PO-00003: franja «Marcada el … por PRUEBA Administrador» y el botón «Quitar la marca» (no lo pulses). (11.16, 11.25)
8. **Almacén → Recibo.** REC-00001, REC-00002 y REC-00003 con el chip «Acomodado», origen su orden de compra, posición destino PISO y la columna «Costo unitario» (2.00 y 3.00 en REC-00001). «Confirmar recibo» apagado con «El recibo ya está confirmado.» **Ojo:** al abrir «Nuevo recibo» y elegir el almacén, «Modo de recepción» dirá «Con acomodo» (los tres recibos se abrieron cambiándolo a «Directo a posición»). (3.9, 3.14)
9. **Almacén → Kárdex de movimientos.** Busca `PRUEBA-C`: arriba un «Ajuste» de +2 con motivo «Reversa de recolección» (EMP-00005) y los «Despacho» en negativo con origen «Recolección EMP-…». Busca `PRUEBA-INT-1`: «Recepción» +100 (REC-00003) y **dos** «Despacho» de −10 y −2 (EMP-00011). (3.13, 5.11, 14.23, 15.24)
10. **Contabilidad → Ventas → OV-00001.** Chip «Despachada», insignia «Recogido», «Quién autoriza el pedido» `PRUEBA Autoriza` con la firma (un trazo ondulado), Despachado = Pedido, «Despachos de la orden» con EMP-00001, panel «Facturas y QuickBooks» con FAC-00001 y, en «Modificaciones», la adición OV-00016. Subtotal 42.00, IVU 4.83, total 46.83. (4.20, 5.10, 14.34)
11. **Contabilidad → Facturación.** Cuatro corridas «Aprobada» (#1 a #4). Facturas FAC-00001 (46.83), FAC-00002 (3.03), FAC-00003 (10.04) y FAC-00004 (60.60), todas «Emitida». En FAC-00002 la descripción de la línea: «OV-00016 (adición de OV-00001 · complementa FAC-00001) · PRUEBA-C PRUEBA PRODUCTO C». Pestaña «Ajustes»: «Al despachar (recoger)». (6.8, 14.35, 14.60)
12. **Contabilidad → Ventas → pestaña «QuickBooks».** «Facturas por pasar a QuickBooks»: FAC-00002, FAC-00003 y FAC-00004. «Ver las ya pasadas»: FAC-00001, por PRUEBA Administrador. Pulsa «Exportar a QuickBooks» → «Exportar y bajar el archivo» y abre el `.iif`: debe traer el aviso de que ya habían salido en otro archivo; el `MEMO` de FAC-00002 dice «OV-00016 (adición de OV-00001 · FAC-00001)»; FAC-00004 trae `PRUEBA-INT-1` cantidad `-12`, precio `5.00`, monto `-60.00` e IVU `-0.60`. Contesta **«Todavía no»**. (6.10–6.19, 14.35, 15.28)
13. **Contabilidad → Impuestos.** «Tasas»: `IVU` 11.5 % con Estatal 10.5 % y Municipal 1 % (creada en esta ejecución). «Simulador» con 100 de producto gravable: `PRUEBA-FARM 1` → 1.00 (con la línea del certificado PRUEBA-E-001); `PRUEBA-FARM 2` → 0.00; `PRUEBA-INT 1` → 1.00; `PRUEBA-OTRA 1` → 11.50. «Exenciones»: FARM 1 (estatal, vigente), FARM 2 (total, vigente), INT 1 (estatal, vigente) y la municipal de FARM 1 dada de baja. «Exención por temporada»: con «Ver los dados de baja» sale `PRUEBA-TEMPORADA`. (13.9–13.15b, 13.22, 15.14)
14. **Listas → Clientes y contratos → PRUEBA-FARM 1.** «Documentos del cliente»: PRUEBA-E-001 «Renovado» con la marca «Respalda exención», PRUEBA-E-002 «Vigente» (hasta 2028-01-05) y un documento «Otro». «Impuestos»: «1 exención(es) vigente(s)». Contacto `PRUEBA Contacto` con el chip de avisos por correo. Panel «Venta» (plegado): ruta `PRUEBA-RUTA NORTE`, «Ruta propia», Titular Ventas 1, Apoyos Ventas 2, «Vendedor propuesto» Ventas 2 («preferido del cliente»). «Cadena»: `PRUEBA-CADENA A`. «Precios especiales»: propio `PRUEBA-A` 7.50 «Precio especial»; bloque «De su cadena «PRUEBA-CADENA A»» en solo lectura (A 8.00, B 13.00). «Avisos al cliente» → «Documentos por vencer»: solo correo, bandeja y SMS apagados sin poder encenderse. (8.15, 9.18, 9.19, 12.7, 12.8, 13.5, 13.31, 13.32)
15. **Clientes → PRUEBA-FARM 2:** precio especial `PRUEBA-A` 7.00 con el «hasta» en ámbar y «Vence en 10 d»; documento PRUEBA-T-001 con «Respalda exención». **PRUEBA-INT 1:** precio especial `PRUEBA-INT-1` 5.00 hasta 2026-12-31 (sin ámbar), documento PRUEBA-INT-E1 «Por vencer», ruta `PRUEBA-RUTA INT`, cadena `PRUEBA-CADENA INT`. (12.16, 13.15b, 15.12–15.14)
16. **Listas → Documentos por vencer.** Con «30 días (el primer aviso)» sale PRUEBA-INT-E1 de `PRUEBA-INT 1` («en 20 días»). PRUEBA-E-001 de FARM 1 **no** sale (está renovado). Con «15 días» la lista queda vacía. (13.29–13.31)
17. **Sistema → Reglas de aviso.** Tres reglas apagadas. Abre «PRUEBA-correo orden» → «Vista previa»: sin número, «Con datos de ejemplo.» (mira si la lista de adjuntos dice «Sin adjuntos» o `firma-OV-00012.png`); con `OV-00002` y «Personal»: tabla de líneas, Estatal 0.63, Municipal 0.06, total 6.69, «Autorizó: PRUEBA Autoriza — firma adjunta» y la nota `<b>prueba</b>` **como texto literal**; con «Cliente» no sale la nota; con «Inglés» las etiquetas en inglés; con `OV-99999`, «Orden de venta 'OV-99999' no encontrada.» Pestaña «Registro»: cuatro filas «Enviado» por la aplicación (documento por vencer y precio especial por vencer, a Ventas 1 y Ventas 2) y dos «Omitido» de «(Vendedor de la orden)» con «La orden no tiene un vendedor con usuario activo en la compañía.» (8.9–8.13, 8.18, 13.28)
18. **Sistema → Trabajos programados → «Avisos de documentos por vencer».** Último resultado: «0 aviso(s) nuevo(s): 0 por vencer y 0 vencido(s); 2 ya se habían avisado.» (13.26, 13.27)
19. **Sistema → Ajustes de la compañía → Operación.** «Avisos de vencimiento»: 30, 15 y 5 días; «Avisar al cliente» apagado. «Modificaciones de órdenes»: «No pide». «QuickBooks» → «Cuenta de órdenes de compra»: «Purchase Orders». «Ventas»: la línea de ayuda «El correo con la orden al solicitarla se enciende en Sistema → Reglas de aviso…». (8.1, 11.28, 13.23, 14.49)
20. **Pulso del día → «Necesita tu atención».** Ya no debe haber «Ruta de venta sin titular» (las tres rutas tienen titular); sí debe salir el aviso de las 3 facturas por pasar a QuickBooks. Entra después con el Supervisor de ventas y mira si ve ese panel (hallazgo S2). (9.4)
21. **Sistema → Roles y usuarios.** Los nueve usuarios «PRUEBA …» con su rol; Ventas 1 con el permiso extra `sales.price`. (P.1, P.2)

### Con el Supervisor de ventas (`teikem+prueba-supervisor@cerevelo.com`)

22. **Análisis → Análisis de ventas** (abre en «Por ruta»), mes diciembre de 2026: `PRUEBA-RUTA INT` 60.00 (Titular Ventas 1), `PRUEBA-RUTA NORTE` 45.00 con cuota 1,000.00, `PRUEBA-RUTA SUR` 0.00; «Sin representante» 9.00; «Total del mes» 114.00; **«Diferencia por revisar» 0.00**. La leyenda debe decir que la cuota se mide por persona. (9.28, 9.30, 15.30)
23. **«Por cadena»:** `PRUEBA-CADENA INT` 60.00, `PRUEBA-CADENA A` 45.00 (al desplegar, `PRUEBA-FARM 1`), «Sin cadena» 9.00, «Diferencia» $0.00, y el gráfico «Venta por cadena». (10.20, 15.31)
24. **«Movimiento de productos»**, diciembre: 29 unidades y 114.00; `PRUEBA-INT-1` 12 vendidas, existencia 88; `PRUEBA-C` 14 vendidas, existencia 167; `PRUEBA-A` 2 y `PRUEBA-B` 1 (las piezas del kit); el kit no sale. Grupos «Inventario y cobertura» y «Reorden». (7.8, 7.9, 15.32)
25. **«Gráficos»:** los cinco dibujan y «Venta por mes» trae diciembre con 114.00. (7.10, 15.33)
26. **«Configuración»:** «Rutas» (tres rutas con su titular; en NORTE, «Personas» con «Mostrar el historial» enseña al Supervisor cerrado dos veces y con «Mostrar las anuladas» a Oficina); «Representantes» (`PRUEBA-REP SUR`); «Cuotas» → por ruta, 1,000 en NORTE en diciembre; «Importar historial» → sube `historial-ventas-PRUEBA.csv` y pulsa «Simular»: 7 líneas, 281.00 «cuadra», 2026-09 = 140.00 y 2026-10 = 141.00, un cliente y un ítem sin emparejar. **No pulses «Importar de verdad».** (7.12–7.15, 9.8, 9.13, 9.27)
27. **Listas → Cadenas.** `PRUEBA-CADENA A` (3 clientes), `PRUEBA-CADENA OTRA` (1), `PRUEBA-CADENA INT` (1); con «Ver inactivas», `PRUEBA-CADENA VACIA`. En la A: panel «Precios especiales» con A 8.00 y B 13.00, sin el recuadro de avisos; «Agregar por nombre» con `PRUEBA-FARM` y «Simular»: «3 coincidencias · 0 por asignar · 0 por mover · 3 ya están…»; filas de no más de unos 56 px. (10.14, 10.22, 12.13)
28. **Contabilidad → Ventas.** Columnas «Ruta de venta», «Vendedor» y «Cadena»: OV-00005 con NORTE / Ventas 2 / CADENA A; OV-00018 con NORTE / Ventas 2; OV-00020 con INT / Ventas 1 / CADENA INT; las de `PRUEBA-SIN CADENA 1` con «—». Filtros por ruta, vendedor y cadena. Abre el borrador OV-00006: `PRUEBA-A` 7.50 «Precio especial» y `PRUEBA-B` 14.00 sin chip (conserva el origen del día en que se guardó). (9.25, 10.19, 12.11, 12.13)
29. **Pestaña «Por aprobar»:** vacía (no queda nada pendiente). Abre OV-00017 → «Modificaciones»: n.º 1 «Aplicada» (registró PRUEBA Oficina, autorizó PRUEBA Cliente, decidió el Supervisor) y n.º 2 «Rechazada». (14.43–14.47)
30. Abre OV-00018 → «Modificaciones»: n.º 1 (IVU manual 11.5 % en `PRUEBA-A`, +1.58) y n.º 2 (quitar IVU manual, −1.58). Hoy las dos líneas pagan 1 %: IVU 0.15 y 0.06, total 21.21. (14.52–14.55)

### Con Ventas 1 (`teikem+prueba-ventas1@cerevelo.com`)

31. **Contabilidad → Ventas → «Con asistente»**, cliente `PRUEBA-FARM 1`: en el paso 1 debe salir el aviso «Exención de IVU: El certificado de exención de IVU de este cliente vence el 12/26/2026 (en 25 días)…»; forma de pago Crédito, 30 días. En el paso 2: pestaña «Sin marca» con la tarjeta del kit `PRUEBA-KIT1` (chip «Oferta», 12.00, «Se pueden armar: 47», que es 95 ÷ 2); pestaña «PRUEBA»: `PRUEBA-A` 7.50 «Precio especial», `PRUEBA-B` 13.00 con el chip de la cadena, y el campo «Precio de PRUEBA-A» para escribir otro precio. Escribe 500 en `PRUEBA-C`: «Backorder: 360». **Sal sin enviar** (si ya pasaste del paso 1 queda un borrador; bórralo con «Borrar orden»). (4.6–4.10, 12.10, 13.16, 14.14)
32. En la lista de órdenes, que **no** vea «Modificar orden» al abrir OV-00008. (14.12)

### Con Ventas 2 (`teikem+prueba-ventas2@cerevelo.com`)

33. En el asistente, paso de productos: **no** hay campo para escribir el precio. En Listas → Cadenas ve las cadenas en solo lectura. En el menú Contabilidad, que no vea «Precios y ofertas». (10.23, 12.23, 14.13)

### Con Oficina (`teikem+prueba-oficina@cerevelo.com`)

34. **Ventas → OV-00008 → «Modificar orden»:** los cuatro pasos (Líneas, Términos, Autorización, Vista previa); líneas `PRUEBA-C` 13, `PRUEBA-B` 1, `PRUEBA-A` 1; **no** ve «IVU manual». En «Modificaciones»: n.º 1 y 2 «Aplicada» (en «Ver detalle» de la 2, la evidencia `autorizacion-cliente-PRUEBA.png`; en la 1, «Por teléfono»), 3 y 4 «Retirada». Cancela sin guardar. (14.2, 14.9, 14.17)
35. **OV-00012 → «Modificar orden»:** arriba «Recolectada: se puede deshacer» para EMP-00004; línea `PRUEBA-C` Pedido 3, Recolectado 2. Baja a 1 y ve a «Vista previa»: «Se deshace la recolección EMP-00004». **No guardes.** En «Despachos de la orden»: EMP-00004 despachado y EMP-00005 «Deshecho». (14.22, 14.24)
36. **OV-00011 → «Modificar orden»:** las recolecciones EMP-00002 y EMP-00003 deben decir que es un recogido y ya se lo llevó el cliente, y el mínimo de la línea es 4 (hallazgo L7). (14.19)
37. **OV-00014** y **OV-00019 → «Modificar orden»:** ventana de aviso «La orden ya salió completa: solo se le puede añadir…» (OV-00014) y «La orden ya está facturada: solo se le puede añadir…» (OV-00019, con FAC-00003), con el botón «Orden interna de adición». En OV-00014, «Adiciones de esta orden»: OV-00015 con la insignia «Adición». (14.30, 14.31, 14.59)
38. **OV-00020 → «Modificaciones»:** n.º 1, «Autorizó (cliente)» `PRUEBA Cliente INT`, «Por correo», con evidencia. Total 60.60. (15.21)
39. Que **no** vea la pestaña «Por aprobar» y que sí vea la pestaña «QuickBooks». En Facturación, que no tenga «Aprobar y emitir». (6.21, 14.41)

### Con Almacén (`teikem+prueba-almacen@cerevelo.com`)

40. **Almacén → Recolección y empaque.** Busca `OV-00008`: «Solicitada», «Por sacar 15»; la ficha con «Lo que hay que recolectar» y los botones «Recolectar» y «Despachar» (no despaches). Busca `OV-00001`: «Despachada», 100 %, «Recolecciones (1)» con EMP-00001; abre la recolección y pulsa «Eliminar»: «La recolección EMP-00001 ya está facturada (FAC-00001): no se puede deshacer.» (5.2, 5.3, 5.9, 14.61)
41. **Almacén → Recibo → «Nuevo recibo»:** el desplegable «Origen» **no** ofrece «Contra orden de compra». (3.15)

### Con Consulta, Editor de clientes y Solo avisos

42. **Consulta:** ve Productos, Compras, Recibo, Ventas, Facturación, Análisis y Cadenas sin ningún botón de crear, importar, recibir, despachar, modificar ni aprobar; en Ventas no ve la pestaña «QuickBooks»; en Análisis → Configuración, «Solo lectura: para cambiar la configuración…»; no entra a Reglas de aviso. (1.23, 2.16, 3.16, 4.22, 5.13, 6.22, 7.18, 8.23, 9.31, 10.23, 11.29, 13.34, 15.34)
43. **Editor de clientes:** en la ficha de `PRUEBA-FARM 1` puede subir documentos, pero al editar el «Hasta» de PRUEBA-E-001 sale «Este documento respalda una exención de IVU: cambiar su número o su vigencia exige el permiso de impuestos (tax.manage).»; no ve «Nueva exención». (13.7, 13.33)
44. **Solo avisos:** en la regla «PRUEBA-correo orden», la vista previa sin número funciona y con `OV-00002` da «Falta el permiso 'sales.view'.» (8.14)

### Segunda vuelta: empaque, reabrir y unir al envío

45a. **[Administrador] Contabilidad → Ventas → OV-00013.** «Despachada»; `PRUEBA-C` Pedido 3, Despachado 3; «Despachos de la orden»: EMP-00006 «Deshecho» y EMP-00012 «Empacada» con el envío ORD-00004; «Modificaciones»: n.º 1 (bajó de 4 a 3 reabriendo el empaque, −3.34) y la adición OV-00021. Total 10.04. (14.27, 14.33)
45b. **[Administrador] OV-00021:** insignia «Adición», «Adición de OV-00013», entrega a PRUEBA-CONSIGNATARIO 1, «Despachada», recolección EMP-00013 empacada. (14.33)
45c. **[Almacén] Almacén → Recolección y empaque → «Cargas»:** la maestra **EMP-00012** «Empacada», 4 unidades, con OV-00013 (3) y OV-00021 (1), envío ORD-00004. Mira qué «número de factura» muestra: dirá FAC-00004, que **no** es la factura FAC-00004 de Facturación (hallazgo S5). (14.33)
45d. **[Oficina] OV-00013 → «Modificar orden»:** arriba «Empacada: se puede reabrir» para EMP-00012, el aviso de que reabrir exige `warehouse.reopen-pack` y la casilla sin poder marcarse; «Mínimo: 3» en la línea. Cancela. **[Administrador]**, misma ventana: la casilla «Reabrir el empaque …» sí se puede marcar; baja a 2 sin marcarla y ve a «Vista previa»: recuadro rojo «PRUEBA-C está en el empaque EMP-00012: para cambiarla marque «Reabrir el empaque»…» y «Guardar la modificación» apagado. **No guardes.** (14.25, 14.26)
45e. **[Administrador] OV-00012:** EMP-00004 «Recolectada» (se empacó y se reabrió con motivo); debe ofrecer empacar otra vez y no mostrar número de envío. (14.28)
45f. **[Administrador]** Busca dónde se ve el envío ORD-00004: la compañía no tiene el módulo de transporte (hallazgo S6).

### En todas las pantallas nuevas

45. Idioma (ES/EN sin recargar), tema claro y oscuro con contraste legible, y ancho de 360 px sin barra horizontal de página, en cada pantalla que lista el último paso de cada libreto (ver sección 4). En inglés, el aviso de precio especial más caro y el nombre «Special price — …» (12.24).

---

## 6. Dónde están las evidencias

Carpeta de trabajo (temporal, fuera del repositorio): `C:\Users\Luis\AppData\Local\Temp\claude\26063e9da1fa915f\d671983b-2b8a-41be-94ca-7b134cdc7625\scratchpad\solutions\`

- `llamadas.jsonl`: bitácora de las 952 llamadas de las dos vueltas (las de la segunda llevan «v2» en el paso) (paso, usuario, método, ruta, cuerpo, código HTTP y respuesta).
- `6.13-…iif`, `11.18-…iif`, `14.35-…iif`, `15.5-…iif`, `15.28-…iif`: los archivos de QuickBooks que devolvió el API.
- `prev-8.9.html` … `prev-8.14-ejemplo.html`: el HTML de cada vista previa del correo.
- `tk.py`, `ventas.py`, `mods.py`, `oa.py`: los guiones con que se hicieron las llamadas.

La carpeta se puede perder al reiniciar; si hace falta conservarla, cópiala a un lugar fijo.

---

## 7. Segunda vuelta (2026-12-02): lo que dependía de empacar

Mismo API de pruebas y mismas reglas; se volvió a entrar con los usuarios de prueba. Cambio previo hecho por el dueño: contrato «PRUEBA-TARIFA-…» con tarifa fija STANDARD/BOX en los clientes `PRUEBA-*`.

| Paso | Quién | Qué se hizo | Respuesta | Marca |
|---|---|---|---|---|
| 14C preparación | Administrador | «Empacar y crear envío» de EMP-00006 (OV-00013): STANDARD, PRUEBA-CONSIGNATARIO 1, 1 caja de 4 piezas, 2 kg | 200; EMP-00006 «Empacada», envío **ORD-00001** «Sometido» | ✔ |
| 14.25 | Oficina | «Modificar orden» de OV-00013, bajar `PRUEBA-C` a 3 | `edit-options`: EMP-00006 «se puede reabrir», mínimo 4 (0 reabriendo), permiso de reabrir en falso. Guardar sin reabrir: 422 con el texto de 14.26. Guardar marcando reabrir: **403** «Reabrir el empaque exige el permiso warehouse.reopen-pack.» (el aviso largo de la ventana es texto de pantalla) | ✔ |
| 14.26 | Administrador | Bajar a 3 sin marcar reabrir | Vista previa 200 con el bloqueo «PRUEBA-C está en el empaque EMP-00006: para cambiarla marque «Reabrir el empaque» (permiso warehouse.reopen-pack).»; guardar: **422** con ese texto | ✔ |
| 14.27 | Administrador | Bajar a 3 marcando reabrir, autorización completa | 200, modificación n.º 1 «Aplicada» (13.38 → 10.04). Envío ORD-00001 dado de baja ✔. La recolección EMP-00006 **no** quedó «Recolectada»: se deshizo entera («Eliminada»), inventario +4, orden «Solicitada» con 3 reservadas | ✘ (libreto, L12) |
| 14.28 | Administrador | Recolección suelta empacada de otra orden: se empacó EMP-00004 (OV-00012) → envío ORD-00002; «Reabrir el empaque» sin motivo y con motivo | Sin motivo: **400** «Indique el motivo para reabrir el empaque.» Con motivo: 200, EMP-00004 «Recolectada», sin número de envío, se puede volver a empacar; ORD-00002 dado de baja | ✔ |
| 14.29 (repetido) | Oficina / Administrador | Reabrir sin permiso; reabrir una no empacada | 403 sin mensaje; 422 «La recolección EMP-00004 no está empacada.» | ✔ |
| 14.33 preparación | Almacén / Administrador / Oficina | OV-00013 se volvió a despachar (EMP-00012, 3 unidades) y a empacar (envío ORD-00003). Oficina creó la adición **OV-00021** (`PRUEBA-C` × 1): copia «Entrega» y el consignatario de la madre. Almacén la despachó: EMP-00013 | 200 en todo | ✔ |
| 14.33 «Unir al envío» | Almacén | Unir EMP-00013 al envío de OV-00013 sin reabrir | **422** «EMP-00012 ya está empacada: marque «Reabrir el empaque» (permiso warehouse.reopen-pack) para unir esta recolección a su envío.» | ✔ |
| 14.33 | Almacén | Lo mismo marcando reabrir | **403** «Reabrir el empaque exige el permiso warehouse.reopen-pack.» | ✔ |
| 14.33 | Administrador | Marcando reabrir, sin motivo y con motivo | Sin motivo: 400 «Indique el motivo para reabrir el empaque.» Con motivo: 200; las dos recolecciones quedan en la maestra **EMP-00012** (toma el número EMP del empaque reabierto), «Recolectada»; ORD-00003 dado de baja | ✔ |
| Fuera del libreto | Administrador | Se empacó la maestra EMP-00012 para dejar el envío creado | 200; maestra «Empacada», envío **ORD-00004**; OV-00013 y OV-00021 con sus recolecciones «Empacada» | ✔ |

Inventario tras la segunda vuelta: igual que al terminar la primera (`PRUEBA-C` 167 en existencia, 27 reservadas; unidades totales 70,342).

**Sigue sin poder probarse:** QuickBooks Desktop (6.15, 11.20, 15.7, 15.29), el envío por correo del libreto 8 (8.5, 8.16, 8.18 por correo, 8.19, 8.21), «Importar de verdad» el historial (7.17) y todo lo que es solo de pantalla.
