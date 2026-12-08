# Ejecución del libreto de Solutions por el API, Parte 2 (libretos 8 a 13) — 2026-12-08

**Libreto:** `docs/pruebas/libreto-solutions-proceso-y-nuevo.md` (fecha del libreto 2026-11-30 y ampliaciones hasta el 2026-12-08), libretos 8, 9, 10, 11, 12 y 13.
**Para qué:** comprobar que todo funciona y que no se rompió nada tras los lotes 249 a 258 y los mensajes bilingües. Se compara con `ejecucion-solutions-2026-12-01.md`.
**Dónde:** API de pruebas propio `http://localhost:5081` (compilado del commit `c14c31c`, sin correo: `Brevo__ApiKey` vacía, `Auth__Onboarding__Enabled=false`), base local `Teikem_lib2`, compañía «Advance Solutions». Nada contra TEST ni producción, nada de Brevo, nada de QuickBooks (solo se inspeccionó el `.iif`). El API se apagó por su PID al terminar; no se usó `db-reset`; no se tocó código, el libreto, ramas ni commits.
**Cómo:** cada paso se hizo por el API con el usuario que indica el paso (los nueve `teikem+prueba-*`, contraseña genérica), mandando lo mismo que manda la pantalla (se leyeron `web-app/src/features/**`, los controladores y los humos `scripts/smoke-*.sh`). Las ~400 llamadas quedaron en `.../scratchpad/lib2/llamadas.jsonl` (fuera del repositorio): **ninguna respondió 5xx** (378 revisadas en el último corte).
**Marcas:** ✔ comprobado con la respuesta del API o con una consulta · ✘ no coincide con el libreto · P = a verificar en pantalla (se ejecutó la acción de fondo) · NE = no ejecutado.

---

## 1. Resumen

| Libreto | Pasos | ✔ | ✘ | P | NE | Notas |
|---|---|---|---|---|---|---|
| 8. Correo con la orden | 24 | 18 | 0 | 3 | 3 | NE: 8.5, 8.19 y 8.21 (el canal Correo no está configurado en este API: es lo esperado). 8.16 y 8.18 se hicieron con el canal «Aplicación» en lugar de Correo |
| 9. Rutas de venta | 32 | 31 | 0 | 1 | 0 | 9.4 ahora pasa con el Supervisor (el 2026-12-01 daba 403) |
| 10. Cadenas | 24 | 20 | 0 | 4 | 0 | |
| 11. Compras con plantilla y QuickBooks | 30 | 26 | 0 | 3 | 1 | 11.20 es QuickBooks Desktop |
| 12. Precios especiales y ofertas | 24 | 23 | 0 | 1 | 0 | 12.6 ya coincide con el libreto corregido |
| 13. Documentos, exención de IVU y avisos | 37 | 36 | 0 | 1 | 0 | 13.12 ya coincide con el libreto corregido |
| **Total** | **171** | **154** | **0** | **13** | **4** | 2026-12-01 (mismos libretos): 150 ✔ / 7 ✘ / 11 P / 3 NE (ver sección 5) |

**Regresiones: ninguna.** Todo lo que pasaba el 2026-12-01 y se volvió a ejecutar pasa igual o mejor (sección 5). **Bugs de código: ninguno de gravedad**; hay 3 observaciones menores (sección 3.1).

### Cómo se preparó la base (desviaciones de la preparación del libreto, anotadas)

| Qué | Por qué | Cómo quedó |
|---|---|---|
| `db-init` sobre una base vacía `Teikem_lib2` y renombrar por SQL la compañía demo «Advance Logistics» a «Advance Solutions» | `preparar-datos-libreto.sql` exige UNA compañía llamada «Advance Solutions» (`THROW 51001`) y en una base nueva solo existe la demo. Va en la sección 3.3 | El script corrió completo: 9 usuarios, 4 usuarios de portal, 3 roles PRUEBA, 7 clientes, 2 proveedores, módulos, tasa IVU 10.5 % + 1 %, 7 contratos `PRUEBA-TARIFA-…` |
| Categoría `BOXES` y productos `PRUEBA-A` (2.00 / 5.00), `PRUEBA-B` (3.00 / 8.00), `PRUEBA-C` (1.00 / 3.00), `PRUEBA-NUEVO` (0.50 / 1.50) y `PRUEBA-TEMPORADA` (4.00 / 10.00), por el API con el Administrador | Los crea el libreto 1; se hizo lo mínimo. **`PRUEBA-TEMPORADA` se creó aquí desde el principio** (en el libreto 13 el paso 13.19 la crea) | Activos |
| Existencia: **ajustes de inventario** (`POST /inventory/adjustments`, motivo FOUND) en la posición `A01-R01-N1-P01` del almacén ALM-01: A 100, B 50, C 200, NUEVO 40, TEMPORADA 20 | Equivale a los libretos 2 y 3 sin recibir (no son de esta parte). El almacén demo tiene 10 posiciones y zona de recepción con 1 posición, así que aquí sí se podría recibir con acomodo | Ver sección 2 |
| `compras-quickbooks-PRUEBA.csv` importado con el origen QuickBooks, estatus «Enviada» | Para que existan Q1 y Q2 (libreto 11.15) | PO-00001 (350.00) y PO-00002 (220.00), «Vino de QuickBooks»; **no se recibieron** |
| V1: orden de `PRUEBA-FARM 1` (A × 2, B × 1, C × 8 = 42.00 + IVU 4.83), Ventas 1 → despacho por Almacén → corrida de facturación (generar, revisar, aprobar con reautenticación) | El libreto 10.20 y el 9.28 piden la venta de V1 en cadena y ruta | OV-00005 «Despachada», FAC-00001 «Emitida» 46.83 |
| Para el canal «Correo» de la regla del 8.16, se encendió el canal **Aplicación** (APP) | El canal Correo no se puede encender en este API | Regla apagada al final |

Ajustes devueltos al terminar: «La cuota se mide por» = Persona (REP); umbrales 30, 15 y 5; «Avisar al cliente» apagado; las tres reglas de aviso apagadas.

---

## 2. Hoja de seguimiento (documentos creados)

| Letra | Documento | Estado final | Usuario |
|---|---|---|---|
| Q1, Q2 | PO-00001 (PRUEBA-OC-001, 350.00), PO-00002 (PRUEBA-OC-002, 220.00) | Enviadas, «Vino de QuickBooks» | Administrador |
| T1 | PO-00003 (PRUEBA-PL-001, 70.00) | Enviada, «En QuickBooks» (marcada, quitada y vuelta a marcar) | Administrador |
| T2 | PO-00004 (PRUEBA-PL-005, 8.00) | Enviada, «Por pasar» (salió en archivo y se devolvió con «No pasó») | Administrador |
| V1 | OV-00005 (FARM 1, 46.83) | Despachada; recolección EMP-00001; FAC-00001 Emitida (corrida #1 Aprobada) | Ventas 1 / Almacén / Administrador |
| V2 | OV-00001 (FARM 1, C × 2, nota `<b>prueba</b>`, firma) | Solicitada, sin vendedor (libreto 8, antes de las rutas) | Ventas 1 |
| V3 | OV-00002 (FARM 1, C × 2) | Solicitada, sin vendedor | Ventas 1 |
| V4 | OV-00003 (SIN CADENA 1, C × 1) | Solicitada, sin vendedor | Ventas 1 |
| V5 | OV-00004 (FARM 1, C × 1, formulario) | Solicitada; vendedor Ventas 2 (preferido), ruta NORTE | Ventas 1 |
| V6 | OV-00006 (FARM 1: A 7.50 «Precio especial» + B 14.00 lista general) | Borrador | Supervisor |
| — | OV-00007 (SIN CADENA 1: TEMPORADA + C, IVU 0.35) | Borrador | Ventas 1 |
| — | Plantilla `PRUEBA-Plantilla compras` | Activa | Administrador |
| — | Regla `PRUEBA-correo orden` (APP), `PRUEBA-documento por vencer`, `PRUEBA-precio por vencer` | Las tres apagadas | Administrador |
| — | Contacto `PRUEBA Sin Correo` en `PRUEBA-OTRA 1` (marcado para avisos, sin correo; lo creó el sub-caso de 8.15) | Activo | Administrador |

**Rutas:** `PRUEBA-RUTA NORTE` (titular Ventas 1, apoyo Ventas 2; clientes FARM 1 con preferido Ventas 2, y FARM 2; cuota 1,000.00 de diciembre; historial: Supervisor cerrado como titular y como apoyo; Oficina como apoyo anulada) y `PRUEBA-RUTA SUR` (titular Supervisor por el representante `PRUEBA-REP SUR`).
**Cadenas:** `PRUEBA-CADENA A` (FARM 1, FARM 2, FARM 3), `PRUEBA-CADENA OTRA` (OTRA 1), `PRUEBA-CADENA VACIA` (desactivada, sin clientes).
**Precios especiales y listas:** `PRUEBA-LISTA GENERAL` (A 10.00, B 14.00, publicada); cadena A: A 8.00 y B 13.00; FARM 1: A 7.50; FARM 2: A 7.00 hasta 2026-12-18. Ofertas `PRUEBA-OFERTA INCL` y `PRUEBA-OFERTA EXCL` desactivadas.
**Documentos y exenciones:** FARM 1: `PRUEBA-E-001` (estatal, «Renovado», hasta 2027-01-02, respalda la exención estatal vigente) y `PRUEBA-E-002` (hasta hoy + 400 días, 2028-01-12; no respalda exención); documento «Otro» `PRUEBA-OTRO-ED` del Editor; municipal de FARM 1 dada de baja y su documento quitado. FARM 2: `PRUEBA-T-001` exención total.

---

## 3. Hallazgos

No hubo ningún error 5xx ni ningún cálculo equivocado (totales, IVU, IIF con cada orden en 0.00, conciliaciones de «Por ruta» y «Por cadena» en 0.00). No hay ningún ✘.

### 3.1 Observaciones de código (menores, a decidir)

| # | Severidad | Paso | Qué pasa | Reproducción exacta |
|---|---|---|---|---|
| O1 | Baja (ruido en el registro) | 11.10 | La plantilla con nombre repetido responde bien (409 «Ya existe una plantilla de importación con ese nombre.»), pero el servidor escribe en su registro un `fail: Microsoft.EntityFrameworkCore.Update[10000]` con el `DbUpdateException` de `UQ_ImportTemplate` (`prueba-plantilla compras`). El 409 depende de la restricción de la base, no de una consulta previa | `POST /api/v1/purchase-orders/import-templates` dos veces con `name` `PRUEBA-Plantilla compras` y `prueba-plantilla compras` |
| O2 | Informativa | 12.23 | Ventas 2 (solo `sales.view`) recibe **200** en `GET /api/v1/price-lists` y puede leer las listas; el libreto solo exige que en el menú Contabilidad no vea «Precios y ofertas» (eso es de pantalla). Escribir sí da 403 | `GET /api/v1/price-lists` con `teikem+prueba-ventas2@cerevelo.com` |
| O3 | Informativa | 8.15 (sub-caso) | El API acepta guardar un contacto marcado «Recibe avisos por correo» sin ningún correo (200, `hasEmail=false`); el aviso «Marcado para avisos pero sin correo: agréguele un correo.» lo pone solo la pantalla (clave `noticesNoEmail`). Es coherente con lo que dice el libreto, pero ninguna regla del servidor lo impide | `POST /api/v1/clients/{id}/contacts` `{"fullName":"x","receivesEmailNotifications":true,"contactPoints":[]}` → 200 |

### 3.2 El libreto está mal, incompleto o desactualizado

| # | Paso | Qué pasa de verdad | Qué dice el libreto |
|---|---|---|---|
| L1 | 11.29 | El 403 por permiso trae el cuerpo estándar `{"title":"No tiene permiso para esta acción.","status":403,"code":"forbidden"}` (lo mismo en 8.23, 9.31, 12.23, 13.33) | «HTTP 403 **sin mensaje**» |
| L2 | 11.3 a 11.7 | El texto exacto sale en `errors.columns[0]`; el `title` es «Datos inválidos.». Con el delimitador (11.8) sí coincide el `title` | Dan el mensaje como si fuera el título |
| L3 | 8.4 | La etiqueta del destinatario del evento es «Cliente de la orden (correo principal y contactos marcados)»; el libreto la llama «Cliente de la orden» | — |
| L4 | 13.19 | En una base preparada con el script y el libreto 1 el producto `PRUEBA-TEMPORADA` puede ya existir; entonces el alta da 409 «Ya existe un producto con ese SKU para ese dueño.» | «Producto creado.» |
| L5 | 10.15 (b) y 10.11 | «Ningún cliente empieza con ese texto.» y la fila «Excluido» son de pantalla; el API responde 200 con `matched: 0` y, para excluir, `excludeClientPublicIds` en la simulación | Lo presenta como resultado del paso |
| L6 | 8.10 | «Abrir la orden en Teikem» no sale si el API no tiene su dirección web configurada (así fue aquí); el libreto ya lo condiciona | — |
| L7 | H.0 / sección 1.1 | `preparar-datos-libreto.sql` solo funciona sobre una base que ya tenga la compañía «Advance Solutions» (copia de producción restaurada). Sobre una base creada con `db-init` aborta con «No encuentro UNA compañía llamada «Advance Solutions»». Conviene decirlo en H.0 | — |
| L8 | 9.28 | Sin ninguna venta despachada el comparativo sale en 0.00 (diferencia 0.00). Los 45.00 y 60.00 que se ven en la ejecución anterior vienen de libretos 4 a 7 y 15; en esta ejecución, con solo V1 de FARM 1, NORTE muestra 42.00 y cumplimiento 4.2 % (cuota 1,000.00) | Da por hecho que hay ventas de los libretos 1 a 7 |

### 3.3 Condiciones del ambiente

| # | Paso | Condición | Efecto |
|---|---|---|---|
| B1 | 8.5, 8.16, 8.18, 8.19, 8.21 | `GET /notifications/channels` → EMAIL `isConfigured: false`. Guardar una regla con «Enviar por Correo» da 400 «El canal EMAIL todavía no está configurado en Teikem.» | La parte de envío por correo no se puede ejecutar (ni debe: regla de Brevo). Lo comprobado con el canal APP se detalla en el libreto 8 |
| B2 | 11.20 | QuickBooks Desktop es externo | Solo se inspeccionó el `.iif` |

---

## 4. Detalle por libreto

### Libreto 8 — correo con la orden (18 ✔, 3 P, 3 NE)

| Paso | Marca | Qué se hizo y qué respondió |
|---|---|---|
| 8.1, 8.2 | P | Línea de ayuda en Ajustes → Ventas y pestañas «Reglas»/«Registro»: pantalla |
| 8.3 | ✔ | `GET /notifications/events`: `SALES_ORDER_REQUESTED` trae `SELLER` por omisión y `{orderDetail}` (bloque) en el cuerpo del canal EMAIL |
| 8.4 | ✔ | Existe el destinatario del evento `CLIENT` (ver L3) |
| 8.5 | **NE** | `POST /notifications/rules` con EMAIL encendido → **400** «El canal EMAIL todavía no está configurado en Teikem.» (esperado en este API) |
| 8.6 | ✔ | 400 «La variable {orderDetail} es un bloque y solo puede ir en el texto, no en el asunto.» |
| 8.7 | ✔ | Regla `PRUEBA-correo orden` creada apagada, con «Vendedor de la orden» y «Cliente de la orden…» |
| 8.8 | ✔ | V2 = OV-00001 (Ventas 1: borrador, firma PNG, `submit` con contraseña): Solicitada; el Registro queda en 0 filas |
| 8.9 | ✔ | Vista previa sin número: «usedSample = true», adjunto de ejemplo `firma-OV-00012.png` (el libreto ya lo dice) |
| 8.10 | ✔ | Con `OV-00001` y Personal: tabla de líneas, Subtotal, Envío, Estatal (10.5 %) 0.63, Municipal (1 %) 0.06, Total 6.69, «Autorizó: PRUEBA Autoriza — firma adjunta», nota `&lt;b&gt;prueba&lt;/b&gt;` como texto literal, adjunto `firma-OV-00001.png`; sin botón «Abrir la orden» (L6) |
| 8.11 | ✔ | Cliente: sin nota ni botón; líneas, totales y firma presentes |
| 8.12 | ✔ | Inglés: «Sales order», «Order date», «Sales rep», «Customer», «Delivery», «Payment», «Shipping»… (el texto de la regla que mandé iba en español, por eso el saludo no cambia) |
| 8.13 | ✔ | 404 «Orden de venta 'OV-99999' no encontrada.» |
| 8.14 | ✔ | Solo avisos: con número 403 «Falta el permiso 'sales.view'.»; sin número 200 |
| 8.15 | ✔ | Contacto `PRUEBA Contacto`: `receivesEmailNotifications = true`, `hasEmail = true` (chip: P). Sub-caso sin correo: ver O3 |
| 8.16 | ✔ (APP) | Regla activa con el canal Aplicación (Correo no se puede) |
| 8.17 | ✔ | V3 = OV-00002 solicitada |
| 8.18 | ✔ (APP) | Registro: fila APP «(Vendedor de la orden)» → **SKIPPED** «La orden no tiene un vendedor con usuario activo en la compañía.» (igual que el libreto). No hay fila para «(Cliente de la orden)» en el canal APP (el cliente solo recibe por correo); las filas de Correo: NE |
| 8.19 | NE | Buzón del dueño: no salió ningún correo |
| 8.20 | ✔ | V4 = OV-00003 solicitada |
| 8.21 | NE | El «Omitido» del cliente sin correo solo se ve en el canal Correo; por APP solo sale la fila del vendedor «Omitido» |
| 8.22 | ✔ | Regla apagada |
| 8.23 | ✔ | Consulta: `GET` y `POST /notifications/rules` → 403 |
| 8.24 | P | Idioma, tema y 360 px |

### Libreto 9 — rutas de venta (31 ✔, 1 P)

Todos los mensajes salieron con el texto exacto del libreto: 9.3 409 «Ya hay una ruta activa con ese nombre.»; 9.9 «La persona ya es titular de esta ruta.»; 9.10 «La persona es la titular de esta ruta: cierre su asignación antes de ponerla de apoyo.»; 9.11 «La persona ya es apoyo de esta ruta.»; 9.12 400 «La fecha de cierre no puede ser futura.» (con hoy, cierra); 9.14 400 «Escoja el usuario del representante: el vendedor siempre es un usuario de Teikem.»; 9.17 400 «El cliente necesita una ruta antes de asignarle un vendedor preferido.»

| Paso | Marca | Resultado |
|---|---|---|
| 9.1, 9.2, 9.5 a 9.8 | ✔ | Rutas NORTE y SUR sin titular; 9.8: Ventas 1 titular y el Supervisor queda cerrado (con «Mostrar el historial») |
| 9.4 | ✔ | **El Supervisor ya ve «Necesita tu atención»** (`GET /analytics/attention` 200 con dos filas `SALES_ROUTE_NO_PRIMARY`: NORTE y SUR). El 2026-12-01 daba 403 (S2); desde entonces el Supervisor lleva `pulse.attention` (H.3) |
| 9.13 | ✔ | Anular a Oficina: sale solo con `includeVoided`; el historial conserva la asignación cerrada del Supervisor |
| 9.15 | ✔ | `becamePrimary = true`: el Supervisor queda de titular de SUR |
| 9.16 a 9.19 | ✔ | Sin ruta → NORTE «ruta propia»: titular Ventas 1, apoyos Ventas 2; preferido Ventas 2 («propuesto» 12). `seller-options` solo ofrece a Ventas 1 y Ventas 2 |
| 9.20 | ✔ | FARM 2 asignado a NORTE (`updated: 1`) |
| 9.21 | ✔ | «Pasar rutas desde representantes» en simulación: `dryRun true`, 0 y 0 y 0; **no se aplicó** |
| 9.22, 9.23 | ✔ | Borrador de FARM 1: vendedor Ventas 2 «propuesto», ruta NORTE; al solicitar queda como **V5 = OV-00004** |
| 9.24 | ✔ | Al cambiar el preferido a Ventas 1, V5 sigue con Ventas 2 y NORTE (copia congelada); se devolvió |
| 9.25 | ✔ | La lista de órdenes trae `salesRouteName` y `sellerName`; los filtros `routeId` y `sellerUserId` devuelven V5 |
| 9.26 a 9.30 | ✔ | Cuota por ruta, 1,000.00 en NORTE, `by-route` con «diferencia» **0.00**; con V1: NORTE 42.00 (4.2 %), SUR 0, total del mes 42.00; `by-rep` vigente; `quotaBy` devuelto a REP |
| 9.31 | ✔ | Consulta: ver 200; agregar persona y cambiar la ruta del cliente 403 |
| 9.32 | P | Idioma, tema, 360 px, fila de ruta de ~48 px |

### Libreto 10 — cadenas (20 ✔, 4 P)

| Paso | Marca | Resultado |
|---|---|---|
| 10.1, 10.5 | ✔ | Lista (vacía al inicio) y ficha; los textos y paneles: P |
| 10.2 | P | Por API el nombre vacío da 400 «Escriba el nombre de la cadena.» (la pantalla no llama) |
| 10.3, 10.4 | ✔ | Dos cadenas; 409 «Ya hay una cadena activa con ese nombre.» (con `prueba-cadena a`) |
| 10.6 a 10.9 | ✔ | OTRA con OTRA 1 y FARM 3 (`assigned 2`); A con FARM 1; mover OTRA 1 desde otra cadena (`skippedOtherChain` 1, con `moveFromOtherChains` `moved 1`); quitar |
| 10.10 | ✔ | Simulación «PRUEBA-FARM»: 3 coincidencias · 1 por asignar · 0 por mover · 1 ya está · 1 en otra cadena · 0 excluidos; FARM 1 «ALREADY», FARM 2 «ASSIGN», FARM 3 «SKIP_OTHER_CHAIN»; **FARMACIA 4 no aparece**; FARM 2 sigue sin cadena |
| 10.11 | P | Excluir sin volver a simular es de pantalla; por API `excludeClientPublicIds` da `toAssign 0, excluded 1` |
| 10.12 a 10.14 | ✔ | Con «mover»: 1 por asignar y 1 por mover; aplicar deja la cadena A con FARM 1, 2 y 3; simular otra vez da 0 y 0 (idempotente) |
| 10.15 | ✔ | `PR` → 400 «Escriba al menos 3 letras del inicio del nombre.»; `ZZZNOEXISTE` → 200 con 0 coincidencias |
| 10.16 | ✔ | 409 «La cadena tiene 3 clientes activos: quítelos de la cadena antes de desactivarla.» |
| 10.17, 10.18 | ✔ | Cadena desde la ficha (puesta, quitada, devuelta); filtros: A = 3 clientes; «Sin cadena» = FARMACIA 4, INT 1 y SIN CADENA 1 |
| 10.19 | ✔ | V1 (OV-00005) muestra `PRUEBA-CADENA A`; V4 sin cadena; el filtro por cadena A devuelve solo órdenes de FARM |
| 10.20 | ✔ | `by-chain`: CADENA A **42.00** (V1), «Sin cadena» 0.00, conciliación **0.00** |
| 10.21 | P | Panel «Venta» de la cadena (el API da la serie de 12 meses) |
| 10.22 | ✔ | Crear, desactivar, ver con «Ver inactivas», reactivar |
| 10.23 | ✔ | Ventas 2 y Consulta: ven (200); crear y desactivar 403 |
| 10.24 | P | Idioma, tema, 360 px, filas de ~56 px |

### Libreto 11 — compras con plantilla y QuickBooks (26 ✔, 3 P, 1 NE)

| Paso | Marca | Resultado |
|---|---|---|
| 11.1, 11.9 | ✔ | Los ocho campos de la plantilla; la plantilla completa se guarda |
| 11.2, 11.17, 11.30 | P | Título de la ventana, «ver datos», idioma/tema/360 px |
| 11.3 a 11.8, 11.10 | ✔ | Los siete mensajes exactos (400 ×6, 409 ×1; ver L2) |
| 11.11, 11.12 | ✔ | «5 órdenes: 2 listas, 3 bloqueadas»; los tres textos de bloqueo idénticos al libreto (incluido «costos distintos (1, 1.5)») |
| 11.13, 11.14 | ✔ | T1 = PO-00003 y T2 = PO-00004; notas «Importada con la plantilla «PRUEBA-Plantilla compras» PRUEBA-PL-001. [IMP:…]»; reimportar da «Ya se importó antes (orden de compra PO-00003); no se vuelve a crear.» |
| 11.15 | ✔ | T1 y T2: origen EXCEL, «Por pasar»; Q1 y Q2: QUICKBOOKS «Vino de QuickBooks» |
| 11.16 | ✔ | `GET /purchase-orders/quickbooks`: solo T1 (70.00) y T2 (8.00); sin proveedor nuevo; productos nuevos T1 `PRUEBA-A, PRUEBA-B` (2) y T2 `PRUEBA-C` (1); cuenta «Purchase Orders». Q1 y Q2 no salen |
| 11.18, 11.19 | ✔ | Archivo `teikem-quickbooks-compras-20261208-1633.iif`, 2 órdenes por 78.00. Estructura exacta: `!INVITEM` + 3 `INVITEM` (A 5.00/2.00, B 8.00/3.00, C 3.00/1.00, `Y`), `!TRNS`, `!SPL`, `!ENDTRNS`; sin bloque `VEND`; `TRNS PURCHORD` fecha 11/30/2026 cuenta `Purchase Orders` proveedor `PRUEBA-PROVEEDOR 1` **-70.00** `PO-00003` con la nota sin marca, `CLEAR N`, `TOPRINT N`, `DUEDATE` vacía; `SPL` 40.00 cantidad 20 precio 2.00 `PRUEBA-A` y 30.00/10/3.00 `PRUEBA-B`; T2 -8.00 y `SPL` 8.00 cantidad 8 `PRUEBA-C`; **cada orden suma 0.00** |
| 11.20 | NE | Importar en QuickBooks Desktop |
| 11.21 a 11.26 | ✔ | Tras exportar, T1 y T2 «EXPORTED» con archivo y «por PRUEBA Administrador»; exportar otra vez da `alreadyExportedCount 2`; «Sí, ya están» solo T1 → «IN_QUICKBOOKS»; «No pasó» T2 → «PENDING» sin fecha de archivo; T1 con «marcada … por PRUEBA Administrador»; quitar la marca → «EXPORTED», y vuelve a «IN_QUICKBOOKS» |
| 11.27 | ✔ | (a) 409 «La orden de compra PO-00003 ya está en QuickBooks; para volver a exportarla, quítele la marca.»; (b) 422 «La orden de compra PO-00001 vino de QuickBooks: no se exporta ni se marca.» (exportar y marcar); (c) 422 «La orden de compra PO-00004 no ha salido en ningún archivo de QuickBooks; para marcarla a mano use «Marcar como en QuickBooks».» |
| 11.28 | ✔ | «Purchase Orders» por omisión; 160 caracteres → 400 «El nombre de una cuenta de QuickBooks no puede pasar de 159 caracteres.» |
| 11.29 | ✔ | Consulta: lista 200; exportar y listar QuickBooks 403 (ver L1) |

### Libreto 12 — precios especiales y ofertas (23 ✔, 1 P)

| Paso | Marca | Resultado |
|---|---|---|
| 12.1 a 12.4 | ✔ | Lista general A 10.00 y B 14.00 publicada; precio de la cadena A 8.00 «Vigente», «Se cobra hoy» 8.00 `CHAIN_LIST` |
| 12.5 | ✔ | B a 15.00: `aboveGeneral = true`; aviso exacto «Precio especial más caro que la lista general: PRUEBA-B a $15.00 y en la lista general a $14.00. Se cobra el más bajo; corrija el precio especial.»; se cobra 14.00 `GENERAL_LIST` |
| 12.6 | ✔ | (a) las dos fechas pasadas 400 «La fecha «hasta» ya pasó: un precio especial nuevo tiene que valer hoy o después.»; con «Desde» hoy y «Hasta» ayer 400 «La fecha «hasta» no puede ser anterior a la fecha «desde».»; (b) 400 «El precio especial debe ser mayor que cero (hasta 4 decimales).»; (c) mismas fechas: 200 y cambia el precio a 9.00 (devuelto a 8.00); fechas distintas que se cruzan: 409 «La lista se cruza con «Precio especial — PRUEBA-CADENA A (desde el 08/12/2026, sin fecha de fin)» en las mismas fechas y para los mismos clientes o cadenas en: PRUEBA-A. Cambie las fechas o quite esos productos de una de las dos.» |
| 12.7 a 12.9 | ✔ | FARM 1 ve los precios de la cadena (A 8.00, B 15.00) en solo lectura; precio propio 7.50 «Precio especial» (`CLIENT_LIST`); a 9.00 pasa a cobrarse 8.00 `CHAIN_LIST` (gana el más bajo); devuelto a 7.50 |
| 12.10 a 12.13 | ✔ | Catálogo de FARM 1: A 7.50 `CLIENT_LIST`, B 14.00 `GENERAL_LIST` con el aviso «El precio especial «Precio especial — PRUEBA-CADENA A …» pone PRUEBA-B a $15.00, más caro que la lista general ($14.00): se aplica el de la lista general. Corrija el precio especial.». V6 = OV-00006 conserva los orígenes. FARM 2: A 8.00 `CHAIN_LIST`; SIN CADENA 1: A 10.00 y B 14.00 sin chip. Corregir B a 13.00 quita el aviso y se cobra 13.00 de la cadena; V6 conserva B a 14.00 `GENERAL_LIST` |
| 12.14, 12.15 | ✔ | La lista normal solo muestra `PRUEBA-LISTA GENERAL`; con `includeSpecial` salen «Precio especial — PRUEBA-FARM 1…» (CLIENT) y «…PRUEBA-CADENA A…» (CHAIN); `PATCH` de fechas de la dedicada → 422 «Esta lista es el precio especial de «PRUEBA-CADENA A»: el nombre, las fechas y a quién aplica se cambian en «Precios especiales» de su ficha.» |
| 12.16 | ✔ | FARM 2: A 7.00 hasta 2026-12-18, `daysToExpire = 10` (ámbar y «Vence en 10 d»: P) |
| 12.17 a 12.19 | ✔ | Oferta INCL (solo escogidos: FARM 2), quitar al último → 409 «Una oferta «solo para» los escogidos necesita al menos un cliente o una cadena: agregue otro antes de quitar el último, o desactive la oferta.»; con la cadena OTRA agregada se quita FARM 2; OTRA 1 paga C a 2.00 `OFFER`, FARM 1 paga 3.00 |
| 12.20, 12.21 | ✔ | Oferta EXCL (excluye FARM 1); quitar al último excluido queda para todos (el diálogo: P); ambas desactivadas |
| 12.22 | ✔ | Cadena VACIA con un precio: 409 «La cadena tiene precios especiales u ofertas publicados y vigentes (1 listas de precios y 0 ofertas): quítela de ellos antes de desactivarla.»; al quitarlo se desactiva |
| 12.23 | ✔ | Ventas 2: ve (200), agregar 403; Consulta agregar 403 (ver O2) |
| 12.24 | P | Idioma, tema, tarjetas a 360 px |

### Libreto 13 — documentos, exención de IVU y avisos (36 ✔, 1 P)

| Paso | Marca | Resultado |
|---|---|---|
| 13.1 | ✔ | Catálogo `ClientDocumentType`: los tres IVU con `requiresValidTo` e `isTax`; Revendedor solo `isTax`; Registro de comerciante y Otro sin marcas |
| 13.2, 13.3 | ✔ | Sin «Hasta» → 400 «Este tipo de documento lleva vigencia: escriba la fecha «hasta».»; con hoy + 10: `EXPIRING`, 10 días (la pregunta «¿Aplicar la exención?»: P) |
| 13.4, 13.5 | ✔ | Exención estatal sobre ese documento (`scope COMPONENTS`, `STATE`); el documento queda `backsExemption = true` y la exención toma sus fechas |
| 13.6, 13.7 | ✔ | Quitar → 409 «Este documento respalda una exención de IVU vigente: dé de baja la exención en Impuestos antes de quitarlo.»; el Editor cambia el «Hasta» → 403 «Este documento respalda una exención de IVU: cambiar su número o su vigencia exige el permiso de impuestos (tax.manage).» |
| 13.8 | ✔ | Con hoy + 25 (2027-01-02) el documento y la exención toman la fecha nueva |
| 13.9 a 13.11 | ✔ | Simulador con 100: FARM 2 **11.50**; FARM 1 **1.00** (componente estatal `EXEMPT_CLIENT_PARTIAL`, certificado PRUEBA-E-001); Exenciones: FARM 1 «VALID» |
| 13.12, 13.13 | ✔ | Captura única con dos fechas pasadas → 400 «La fecha «hasta» ya pasó: la exención nacería vencida.»; con «Desde» hoy y «Hasta» ayer → 400 «La fecha «hasta» no puede ser anterior a la fecha «desde».»; no queda documento huérfano. Con hoy + 60 y municipal: dos exenciones vigentes |
| 13.14, 13.15 | ✔ | Con las dos exenciones el simulador da **0.00**; dar de baja la municipal (200) y quitar su documento (204): vuelve a **1.00** |
| 13.15b | ✔ | FARM 2: certificado total (hasta hoy + 90), «Todo el impuesto»: simulador **0.00** |
| 13.16 | ✔ | `tax-notice` de FARM 1: nivel `EXPIRING`, «El certificado de exención de IVU de este cliente vence el 01/02/2027 (en 25 días): después se cobrará el IVU.»; FARM 2 `NONE` |
| 13.17 a 13.22 | ✔ | Períodos: 400 «Escriba el nombre del período de exención.», 400 «Escoja al menos una categoría o un producto.», 400 «La fecha final no puede quedar antes de hoy.»; período `PRUEBA-TEMPORADA` hoy→mañana «ACTIVE»; **OV-00007** (SIN CADENA 1): TEMPORADA IVU 0.00 `EXEMPT_PRODUCT_PERIOD`, C 0.35, IVU de la orden 0.35; cambiar «Vale desde» → 409 «El período ya empezó: solo se le puede cambiar la fecha final o darlo de baja.»; dar de baja 200 |
| 13.19 | ✔ (con desviación) | El producto ya se había creado en la preparación; un alta repetida da 409 (ver L4) |
| 13.23, 13.24 | ✔ | Umbrales 30, 15 y 5; «Avisar al cliente» apagado; 400 «Cada umbral es un número entero de días entre -365 y 365 (positivo = antes de vencer, 0 = el día, negativo = después).» y 400 «Hay un umbral repetido.» |
| 13.25 a 13.28 | ✔ | Reglas de «Documento del cliente por vencer» y «Precio especial por vencer» (destinatario «Vendedores del cliente (ruta y preferido)», solo canal APP, activas); el trabajo `DOCUMENT_EXPIRY_SCAN`: **«2 aviso(s) nuevo(s): 2 por vencer y 0 vencido(s); 0 ya se habían avisado.»**; la segunda corrida: **«0 aviso(s) nuevo(s): 0 por vencer y 0 vencido(s); 2 ya se habían avisado.»** (no repite). Registro: 4 filas **SENT** por APP, documento y precio especial, a Ventas 1 y a Ventas 2 (como el 2026-12-01) |
| 13.29, 13.30 | ✔ | «Documentos por vencer» (30 días): PRUEBA-E-001 de FARM 1 «en 25 días», «Por vencer»; con 15 días sale vacía |
| 13.31 | ✔ | Subir `PRUEBA-E-002` (hoy + 400, sin aplicar): `PRUEBA-E-001` pasa a «RENEWED» y desaparece de «Documentos por vencer»; E-002 «VALID» sin respaldar exención |
| 13.32 | ✔ | Bandeja para «Documentos por vencer» → 400 «El aviso de documentos por vencer solo sale por correo.» |
| 13.33, 13.34 | ✔ | Editor: ve y sube un documento «Otro» (200); ver exenciones y aplicar exención 403. Consulta: ve (200), subir 403 |
| 13.35 | ✔ | Las dos reglas apagadas |
| 13.36 | P | Idioma, tema, 360 px |

---

## 5. Comparación con la ejecución del 2026-12-01 (posibles regresiones)

| Paso | 2026-12-01 | 2026-12-08 | Lectura |
|---|---|---|---|
| 8.5, 8.16, 8.18 (correo), 8.21 | ✘ (B3: el API de pruebas no tiene correo) | NE / ✔ con APP | Igual condición del ambiente; ahora se marcan NE |
| 9.4 | ✘ (S2: el Supervisor recibía 403 en `/analytics/attention`) | ✔ 200 con las dos filas | **Mejoró**: el Supervisor ya trae `pulse.attention` |
| 12.6 | ✘ (L4 y L5: el libreto no coincidía) | ✔ | El libreto se corrigió y el comportamiento es el mismo |
| 13.12 | ✘ (L6) | ✔ | Igual |
| 8.9 | ✔ con observación (L2: traía adjunto) | ✔ | El libreto ya lo dice |
| Todos los demás pasos de los libretos 8 a 13 | ✔ | ✔ | **Sin ninguna regresión** |

El 2026-12-01 estos mismos libretos sumaron: 8: 16 ✔/4 ✘/2 P/2 NE; 9: 30/1/1/0; 10: 21/0/3/0; 11: 26/0/3/1; 12: 22/1/1/0; 13: 35/1/1/0. Ahora: 18/0/3/3, 31/0/1/0, 20/0/4/0, 26/0/3/1, 23/0/1/0, 36/0/1/0. Las diferencias en P de 10 (se contó 10.2, 10.11 y 10.21 como P porque son de pantalla y el 2026-12-01 los contó ✔) y de 8 (8.16 y 8.18 contados ✔ con APP; el resto como NE) son de criterio, no de comportamiento. Cambios de comportamiento observados frente a lo que dicen los textos del libreto anterior: ninguno.

---

## 6. Para mirar en pantalla (P)

Contraseña genérica de la sección 1.1. Entre paréntesis, el paso. La base es `Teikem_lib2`; para ver estos datos hay que levantar un API sin correo sobre esa base (`scripts/api-para-pruebas.ps1` o las variables de la sección «Dónde»).

**Administrador:**
1. Sistema → Ajustes de la compañía → Operación → Ventas: la ayuda «El correo con la orden al solicitarla se enciende en Sistema → Reglas de aviso…» con el enlace «Abrir Reglas de aviso» (8.1). Pestañas «Reglas» y «Registro» (8.2).
2. Reglas de aviso → `PRUEBA-correo orden` → «Vista previa»: sin número «Con datos de ejemplo.» y adjunto `firma-OV-….png`; con `OV-00001` y Personal: tabla, Estatal 0.63, Municipal 0.06, total 6.69, «Autorizó: PRUEBA Autoriza — firma adjunta» y la nota `<b>prueba</b>` como texto literal; con «Cliente» sin nota; con «Inglés» etiquetas en inglés; `OV-99999` → «Orden de venta 'OV-99999' no encontrada.» (8.9 a 8.13). «Registro»: dos filas «Omitido» (APP) de «(Vendedor de la orden)» con «La orden no tiene un vendedor con usuario activo en la compañía.» y los 4 avisos de documento y precio especial «Enviado» (8.18, 13.28).
3. Ficha de `PRUEBA-FARM 1` → contactos: chip de avisos por correo en `PRUEBA Contacto` (8.15); panel «Venta» (plegado): `PRUEBA-RUTA NORTE`, «Ruta propia», Titular Ventas 1, Apoyos Ventas 2, «Vendedor propuesto» Ventas 2 (9.16, 9.18, 9.19); «Documentos del cliente»: PRUEBA-E-001 «Renovado» con «Respalda exención», PRUEBA-E-002 «Vigente» (13.3, 13.5, 13.31); «Impuestos»; «Avisos al cliente» → «Documentos por vencer» solo correo (13.32); «Precios especiales»: propio A 7.50 y bloque de solo lectura «De su cadena «PRUEBA-CADENA A»» (12.7); «Cadena».
4. Análisis → Análisis de ventas → «Configuración» → «Rutas» (9.1 a 9.13), «Representantes» (9.14, 9.15), «Cuotas» (9.27), «Ajustes» (9.26); pestaña «Por ruta» (9.28: NORTE 42.00, cuota 1,000.00, «Diferencia por revisar» 0.00) y «Por cadena» (10.20: CADENA A 42.00, «Sin cadena» 0.00, diferencia $0.00).
5. Listas → Cadenas: textos, panel «Venta», «Agregar por nombre» (10.1, 10.5, 10.10 a 10.14, 10.21, 10.23; incluir la fila «Excluido» sin volver a simular, 10.11; el mensaje «Ningún cliente empieza con ese texto.», 10.15). Las filas no deben pasar de ~56 px (10.24).
6. Contabilidad → Compras → «Importar» → «Plantilla (la del usuario)» (11.1, 11.2) y su ventana «Nueva plantilla de importación de órdenes de compra»; botón «QuickBooks»: ventana «Pasar órdenes de compra a QuickBooks» con PO-00004 y la ficha de PO-00003 con «Marcada el … por PRUEBA Administrador» y «Quitar la marca» (11.16, 11.17, 11.25); columnas «Origen» y «QuickBooks» (11.15). **No pulses «Exportar» salvo que quieras otro `.iif`.**
7. Contabilidad → Precios y ofertas y fichas de cliente/cadena: avisos y chips «Cadena PRUEBA-CADENA A», «Precio especial», «Vence en 10 d» en ámbar para FARM 2 (12.4 a 12.16); «Ver también los precios especiales» (12.14); pedido guiado de FARM 1 (12.10) y OV-00006 (12.11, 12.13).
8. Listas → Documentos por vencer (13.29 a 13.31); Impuestos → Simulador (FARM 1 = 1.00, FARM 2 = 0.00), Exenciones, Exención por temporada con «Ver los dados de baja» (13.9 a 13.22); Sistema → Ajustes → «Avisos de vencimiento» (13.23); Sistema → Trabajos programados → «Avisos de documentos por vencer»: último resultado «0 aviso(s) nuevo(s): 0 por vencer y 0 vencido(s); 2 ya se habían avisado.» (13.26, 13.27).

**Supervisor de ventas:** Pulso del día → «Necesita tu atención» ahora debe mostrar «Ruta de venta sin titular» solo si hay rutas sin titular (en esta base las dos tienen titular; 9.4).
**Ventas 1:** pedido guiado de `PRUEBA-FARM 1` con aviso de exención (13.16) y de `PRUEBA-SIN CADENA 1` con IVU 0.00 en `PRUEBA-TEMPORADA` (13.21: la orden OV-00007 existe como borrador).
**Idioma, tema y 360 px** en todas las pantallas de estos libretos (8.24, 9.32, 10.24, 11.30, 12.24, 13.36).

---

## 7. Qué quedó sin ejecutar y por qué

| Paso | Motivo |
|---|---|
| 8.5, 8.19, 8.21 | Canal Correo sin configurar (regla del dueño: nunca Brevo). 8.16 y 8.18 se ejecutaron con el canal Aplicación |
| 11.20 | QuickBooks Desktop (externo) |
| 9.21 «Aplicar» | El libreto dice no pulsarlo; solo se simuló |
| Todos los pasos de idioma, tema y 360 px | Solo en pantalla |

Evidencias (temporales, fuera del repositorio): `/tmp/claude-0/-home-user-teikem/b768e90b-5e9d-52c0-96bf-5aacc6644880/scratchpad/lib2/` — `llamadas.jsonl`, `marcas.txt`, `11.18.iif`, `prev-8.10.html`, `api.log` y los guiones `tk.py`, `base*.py`, `l8*.py` a `l13*.py`.
