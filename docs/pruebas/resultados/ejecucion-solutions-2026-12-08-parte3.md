# Ejecución por el API de la PARTE 3 del libreto de Solutions — 2026-12-08

**Libreto:** `docs/pruebas/libreto-solutions-proceso-y-nuevo.md` — libretos **14** (modificaciones de órdenes, Lote 249), **16** (numeración, Lotes 250 a 253), **17** (portal del cliente), **18** (app móvil del personal), **19** (ruta del vendedor, Lote 256), **20** (cuentas por cobrar y morosidad, Lote 257), **21** (autorización de ventas con vencido, Lote 258) y el **Anexo B** (mensajes de error con su código HTTP).
**Dónde:** API de pruebas local `http://localhost:5082` (rama `master`, commit `c14c31c`), **sin correo** (`Brevo__ApiKey` vacío, canal EMAIL sin configurar), `Auth__Onboarding__Enabled=false`, base propia **`Teikem_lib3`** (db-init + `scripts/pruebas/preparar-datos-libreto.sql`; la compañía demo se renombró a «Advance Solutions» en esa base). Nada contra TEST ni producción, nada de Brevo, sin `db-reset`. Esta parte la ejecutó un agente; otras partes del libreto las ejecutan otros agentes en sus propias bases.
**Cómo:** cada paso se hizo por el API con el usuario que indica el paso, mandando lo mismo que manda la pantalla (se leyó `web-app/src/features/**` y `app-movil/src` para copiar cada llamada: asistente de 4 pasos con `POST /submit`, «Modificar orden», portal con confirmación de computadora y MFA reales, etc.). **Nada se editó en `src/` ni en el libreto; no hay commit.** Bitácora de las **1051 llamadas** (ninguna respondió 5xx; 831 fueron 2xx y 220 4xx esperadas) en `llamadas.jsonl`, y de los 377 resultados por paso en `resultados.jsonl` (carpeta de trabajo, ver sección 6).
**Marcas:** ✔ = comprobado con la respuesta del API o una consulta a la base · ✘ = no coincide con el libreto · P = a verificar en pantalla (resultado visual; si había acción de fondo, se ejecutó) · NE = no ejecutado. **Un paso con ✔ puede tener además texto de pantalla (etiquetas, colores, botones, mapa) que no se vio:** esas partes van en la guía de la sección 5.

> **Lo que se ejecutó y lo que no.** No se abrió ninguna pantalla ni ningún teléfono. Todo lo que el libreto describe como texto de pantalla, posición de botones, mapa, tema, idioma o 360 px **no está comprobado**. Tampoco se importó nada en QuickBooks ni salió ningún correo (en el registro de avisos todo `EMAIL` quedó `SKIPPED` con «El canal EMAIL todavía no está configurado en Teikem.»: es lo esperado y deja **NE** lo que depende de leer el buzón: 19.39, 20.38 y 21.37).

---

## 1. Resumen

| Libreto | Pasos | ✔ | ✘ | P | NE | Notas |
|---|---|---|---|---|---|---|
| 14. Modificaciones de órdenes (249) | 63 | 62 | 0 | 1 | 0 | Todo por el API, incluido el empaque (14C) y «Unir al envío». 14.32: se provocó también «adiciones abiertas» (la vez pasada «no probado») |
| 16. Numeración (250 a 253) | 24 | 20 | 0 | 4 | 0 | Los 4 P son de pantalla (explicación de comodines, ayuda, «Descartar», idioma/tema/360 px) |
| 17. Portal del cliente | 45 | 37 | 1 | 5 | 2 | **✘ 17.8**: el código MFA equivocado da 401 «Código MFA inválido.», no 400 «El código no es válido o venció.». NE: 17.29 y 17.45 (teléfono) |
| 18. App móvil del personal | 30 | 25 | 0 | 2 | 3 | NE: 18.17, 18.29 y 18.30 (modo avión, huella, tamaño: exigen teléfono) |
| 19. Ruta del vendedor en campo | 40 | 31 | 0 | 7 | 2 | NE: 19.14 (modo avión) y 19.39 (buzón). La caminata con GPS y la sugerencia «¿Registrar la visita?» se probaron con coordenadas simuladas por el API |
| 20. Cuentas por cobrar y morosidad | 39 | 36 | 0 | 2 | 1 | Los días del libreto suponen el 10/12/2026; hoy es el 8/12 (ver C12). NE: 20.38 (buzón) |
| 21. Autorización de ventas con vencido | 38 | 36 | 0 | 1 | 1 | 21.33 (caducidad): el paso del tiempo se **simuló por SQL** a mi base (no se esperó 1 hora). NE: 21.37 (buzón) |
| **Total libretos** | **279** | **247** | **1** | **22** | **9** | |
| **Anexo B** (mensajes con su código HTTP, solo los de estos libretos) | 122 mensajes | 116 | 2 | 0 | 4 | ✘: 17.8 (arriba) y «Ya tienes una jornada abierta…» (C11: no reproducible en secuencia). NE: «cambio grande sin `confirmLargeChange`» (necesita más de 20 facturas conciliadas), «dos promesas a la vez», «dos personas deciden a la vez» (carreras) y «borrar un borrador vacío con historial» (inalcanzable por el API) |

**Regresiones: ninguna.** Todo lo que ya se había ejecutado en la vuelta del 2026-12-01 (libreto 14) y en la del 2026-12-04 (portal y app) da lo mismo o mejor; el detalle está en la sección 4.5. Sí hay **9 observaciones de producto** (ninguna grave, ver 3.1) y **15 correcciones sugeridas al libreto** (3.2).

### 1.1 Cambios de configuración que se hicieron en mi base (variantes legítimas)

| Qué | Por qué | Cómo quedó |
|---|---|---|
| Categoría `BOXES`, productos `PRUEBA-A` (2/5), `PRUEBA-B` (3/8), `PRUEBA-C` (1/3) y `PRUEBA-NUEVO` (0.5/1.5) con existencia 100, 50, 200 y 40 (ajuste «Encontrado» en la posición `A01-R01-N1-P01`) | Los libretos 1 a 7 los ejecuta otro agente en otra base; aquí se necesitaban mínimos para vender | Queda creado. **No** existen `PRUEBA-INT-1`, `PRUEBA-KIT1` ni `PRUEBA-TEMPORADA` (los pasos que los nombran usaron `PRUEBA-C`) |
| Ruta `PRUEBA-RUTA NORTE` (titular Ventas 1, apoyo Ventas 2) con `PRUEBA-FARM 1` y `PRUEBA-FARM 2`; vendedor preferido de FARM 1 = Ventas 2; representante `PRUEBA-REP VENTAS1` (usuario Ventas 1) asignado a FARM 1 y FARM 2; ruta vacía `PRUEBA-RUTA SUR` | Libretos 19 (cobertura) y 21 (aviso a la ruta). El script de preparación no crea representantes (libreto 19, nota) | Queda creado |
| Exención de IVU **estatal** de `PRUEBA-FARM 1` (certificado `PRUEBA-E-001`, 2026-01-01 a 2027-06-30) | Libreto 14F la exige («libreto 13 vigente») | Vigente. Por eso las órdenes de FARM 1 pagan 1 % de IVU (ver 3.2, C7) |
| Consignatario `PRUEBA-CONSIGNATARIO 1` (código `PRBCONS1`) de `PRUEBA-SIN CADENA 1` | Libreto 14B/14C («Entrega») | Queda creado |
| La compañía **conserva el módulo `LTL_GROUND`** (la demo lo trae; Solutions no) | No se apagó para no tocar la base más de lo necesario | Efecto: aquí el envío de un empaque **sí** se consulta por `GET /orders` (en la vuelta pasada daba 403 por falta de módulo) |
| `FAC-00001` y `FAC-00002` confirmadas «En QuickBooks» (`quickbooks/confirm`) y su fecha `QuickBooksAt` retrasada 2 días **por SQL** | El libreto 20.8 supone facturas pasadas a QuickBooks «antes de hoy» (libreto 6) | Quedan marcadas |
| Se simuló el paso del tiempo **por SQL** (tabla `SalesOrderAuthRequest.ExpiresAtUtc`, 21.33) y `SalesFieldSession.StartedAtUtc/EndedAtUtc` (jornada «cerrada hace más de 24 h», Anexo B) | No hay forma de adelantar el reloj por el API | Solo en mi base |

Todo lo que los libretos piden devolver quedó devuelto: modo de morosidad «Apagado» y 48 horas de caducidad; «Segunda aprobación» = «No pide»; evidencia del cliente = como la compañía; «Cuándo se factura» = «Al despachar»; numeración de orden de compra y de venta restablecida (16.22); permiso `orders.overdue_override` quitado al Supervisor y a Ventas 2; topes quitados; promesas revocadas; bloqueo por vencido de los clientes en «Usar el de la compañía»; reglas de aviso «orden por autorizar» y «resuelta» quedaron **creadas solas** (21.7 y 21.13) con solo campana (correo apagado, como piden 21.8 y 21.13).

---

## 2. Hoja de seguimiento (documentos creados)

| Letra | Documento | Cliente | Estado final |
|---|---|---|---|
| V1 | `OV-00001` (C × 1, total 3.03), recolección `EMP-00001`, factura `FAC-00001` | PRUEBA-FARM 1 | Despachada, facturada y pasada a QuickBooks |
| — | `OV-00013` (adición de `OV-00001`), `FAC-00002` | PRUEBA-FARM 1 | Despachada, facturada («complementa FAC-00001») |
| M1 | `OV-00002` (modificaciones 1 y 2 aplicadas; 3 retirada) | PRUEBA-SIN CADENA 1 | Solicitada: C 13, B 1, A 1 |
| M2 | `OV-00005` («Entrega»; modificación 1 deshizo `EMP-00003`) | PRUEBA-SIN CADENA 1 | Despachada parcial: Pedido 3 = Recolectado 2 + Reservado 1 |
| M3 | `OV-00006` (modificación 1 reabrió el empaque `EMP-00004`; adición `OV-00012` unida al envío) | PRUEBA-SIN CADENA 1 | Despachada |
| M4 / A4 | `OV-00008` y su adición `OV-00009` | PRUEBA-SIN CADENA 1 | Despachada / Solicitada |
| M5 | `OV-00014` (mod. 1 aprobada por el Supervisor; mod. 2 rechazada) | PRUEBA-SIN CADENA 1 | Despachada |
| M6 | `OV-00016` (IVU manual y quitar IVU manual) | PRUEBA-FARM 1 | Solicitada |
| M7 | `OV-00017`, factura `FAC-00003` (sin despachar) | PRUEBA-FARMACIA 4 | Solicitada, facturada |
| I1 | `OV-00018`, `FAC-00004` (13.38) | PRUEBA-INT 1 | Despachada, facturada |
| PP1 / PP2 | `OV-00019` (despacho parcial y total) y `OV-00020` (cancelada) | PRUEBA-FARM 1 | Despachada / Cancelada |
| MP1 / MP2 | `OV-00021` (app, 12.12) y `OV-00022` (borrador en la app) | FARM 1 / FARM 2 | Solicitada / Borrador |
| R1 | `OV-00023` (ruta del vendedor, 3.03) | PRUEBA-FARM 1 | Solicitada |
| O1 / O2 | `OV-00024` («Solo avisar») y `OV-00025` («Autorizar y solicitar» del Administrador) | PRUEBA-FARM 1 | Solicitadas |
| O3 a O13 | `OV-00031` (autorizada), `OV-00032` (autorizada con promesa 300), `OV-00033` (consumió la promesa), `OV-00034` (rechazada y retirada), `OV-00037` y `OV-00038` (tope = T), `OV-00039` (el Supervisor sin tope), `OV-00046` (caducada), `OV-00048` (retirada), más borradores de las pruebas negativas | PRUEBA-FARM 1 | Ver estatus en la sección 4.4 |

Numeración: orden de compra `PO-2026-00001` (patrón nuevo, 16.15) y órdenes de venta `OV-00001` a `OV-00051`; facturas `FAC-00001` a `FAC-00004`; recolecciones `EMP-00001` a `EMP-00014`; envíos `ORD-00001` a `ORD-00004`. Corridas de facturación 1 a 4. Reporte de cobros vigente: lote `f6c8c84f…` (corte 2026-12-08, `PRUEBA-facturas-abiertas.csv`), con dos lotes anteriores «Reemplazado».

---

## 3. Hallazgos

No hubo ningún error 5xx ni un resultado de cálculo equivocado: totales, IVU, reservas, inventario, archivos `.iif`, conciliación de cobros, topes y promesas dieron lo que el libreto espera (con las diferencias de fecha de C12).

### 3.1 Observaciones de producto (código; no se arregló nada)

| # | Dónde | Reproducción exacta | Severidad |
|---|---|---|---|
| **P1** | Numeración, mensajes bilingües (libreto 16.8 a 16.12, 16.24) | `POST /api/v1/tenant/numbering/preview` con cabecera `Accept-Language: en` y `{"kind":"PURCHASE","pattern":"PO-{zz}-#####","resetPeriod":"NEVER"}` → 200 con `"error": "El comodín {zz} no existe. Use …"` **en español** (lo mismo con los otros cuatro errores de la vista previa). `PUT /api/v1/tenant/numbering/PURCHASE` con el mismo patrón y `Accept-Language: en` (tras `/auth/reauth`) → 400 «The wildcard {zz} does not exist. Use {yyyy}, {yy}, {MM}, {dd}, {HH}, {mm}, {ss}, {client} **o** {consignee}.» (la «o» quedó en español). La pantalla muestra en vivo el error de la vista previa: con la web en inglés saldría en español | Baja (i18n). El libreto 16.24 dice que los errores del servidor siguen en español «por diseño»: el `PUT` ya no lo hace, así que ahora es inconsistente |
| **P2** | Importar «Facturas abiertas» (20.6) — verificar en pantalla | `POST /receivables/import` (simulación) con `PRUEBA-facturas-abiertas.csv` y corte de hoy: `counts.external` = 6 pero la lista `external` trae **7** filas (la 7.ª es `2026-9007` de «PRUEBA-DROGUERIA SIN CLIENTE», `origin` = `UNMATCHED`). `ReceivablesImport.tsx` titula el acordeón con `report.external.length`, así que debería decir «Externas (7)» y repetir en esa lista la factura que también sale en «Nombres sin emparejar». El libreto dice «Externas (6)» | Baja (pantalla por confirmar) |
| **P3** | Ruta del vendedor, jornada «Solo llegadas» (19.26) | `POST /sales-field/sessions` `{"mode":"CHECKIN","lat":18.4655,"lng":-66.1057}` y `POST …/pings` con un punto → **200 `accepted:1`**; el informe de esa jornada trae `pathPointCount: 1`. El libreto dice «Sin camino: no se registra el camino» (la app no manda puntos en ese modo, pero el servidor no lo impide) | Baja |
| **P4** | Informe «Ruta del vendedor», atribución de órdenes (19.22, 19.25) | Con tres jornadas de Ventas 1 el mismo día, la orden R1 (`OV-00023`, creada **después** de terminar todas) se cuenta en la **jornada sin visitas** (la última iniciada antes de la orden) y las 14 órdenes anteriores del día en la primera. Código: `SalesFieldReportService` (`candidates.LastOrDefault(s => s.StartedAtUtc <= o.AtUtc)`). Es coherente con el diseño («una orden va a UNA jornada»), pero con jornadas cortas y varias en un día reparte las órdenes de forma poco intuitiva | Info |
| **P5** | Aviso de «orden por autorizar» descartado (21.7, 21.9) | Pedir autorización y **aprobarla, rechazarla o retirarla en menos de unos segundos**: en `/notifications/log` las filas `SALES_AUTH_REQUESTED` de esa solicitud salen `SKIPPED` con «La solicitud de autorización ya no está pendiente: no se avisa.» y nadie recibe el aviso en la campana (pasó con `OV-00032` y `OV-00034`). Es por diseño (el aviso ya no sirve), pero quien pruebe rápido creerá que no llegó. Con 6 a 8 s de espera, todo llegó, una vez por persona y canal, sin repetidos | Info |
| **P6** | Destinatarios del aviso (21.7) | En la base demo el registro de `SALES_AUTH_REQUESTED` trae **6 personas** × 2 canales (Administrador, Supervisor, Ventas 1, Ventas 2 **y** `teikem+support@` y `teikem+admin@`, usuarios del seed demo que tienen el permiso). En una copia de producción puede haber más administradores con `orders.overdue_override`: el libreto dice «una fila por persona … Administrador, Supervisor, Ventas 1 y Ventas 2» | Info |
| **P7** | Pedir autorización a una adición (Anexo B, 21.31) | La adición se crea ya **Solicitada**, así que `POST /sales-orders/{adición}/request-authorization` responde «Solo se puede pedir autorización para una orden en borrador.» y el texto «La orden interna de adición no necesita autorización por vencido.» **no se puede provocar** | Info (texto inalcanzable) |
| **P8** | Opción «Sobre un monto» (14.36) — **ya reportado el 2026-12-01 (S3), sigue igual** | `PATCH /sales-order-changes/settings {"approvalMode":"ABOVE_AMOUNT"}` sin monto → 400 «Con «Arriba de un monto» (ABOVE_AMOUNT) indique un monto mayor que 0.» (`SalesOrderChangeService.SettingsAmountRequired`); la web dice «Sobre un monto» (`es.json:9129`) | Baja |
| **P9** | Vista previa de un cambio de precio sin `sales.price` (14.15) — **ya reportado (S4), sigue igual** | Oficina: `POST …/changes/preview` con `PRICE` → 200 sin bloqueo; `POST …/changes` → 403 «Cambiar el precio exige el permiso de precios (sales.price).» | Info |

### 3.2 El libreto está mal o desactualizado (correcciones sugeridas al texto; no se tocó el archivo)

| # | Paso | Qué pasa de verdad | Qué dice el libreto |
|---|---|---|---|
| **C1** | 17.8 y Anexo B 17.8 | Login del portal con código MFA malo: **401** «Código MFA inválido.» (`AuthService.cs:212`). Al **confirmar la inscripción** con código malo: 400 «Código inválido.». «El código no es válido o venció.» (400) solo existe en el código por correo del onboarding (`AuthService.Onboarding.cs:35`) | 400 «El código no es válido o venció.» |
| **C2** | 14.12, 14.62 y Anexo B (11.29, 12.23, 14.29) | Un 403 por falta de permiso **ya trae cuerpo** `{"title":"No tiene permiso para esta acción.","code":"forbidden"}` (y en inglés «You do not have permission for this action.») | «HTTP 403 sin mensaje» / «respuesta vacía del servidor». Lo mismo en 14.29: «403 sin mensaje en el cuerpo» |
| **C3** | 14.36 | Ver P8: el servidor dice «Arriba de un monto» | «Sobre un monto» |
| **C4** | 14.32 | El mensaje «La orden tiene adiciones abiertas (OV-…)…» **sí se puede provocar**: orden «Solicitada» no despachada a la que se le creó una adición abierta, cancelada por el Administrador → 422 con ese texto (probado: `OV-00010` con la adición `OV-00011`). La vez pasada quedó «no probado» | «No se puede provocar con una orden que ya salió completa»; variante «no se ejecutó» |
| **C5** | 16.6, 16.9 | El código del reinicio por API es `YEAR`, `MONTH`, `DAY` o `NEVER` (`YEARLY` da 400 «El reinicio debe ser NEVER, YEAR, MONTH o DAY.»). Guardar sin haber confirmado la identidad da 403 AAL2 **antes** de validar el patrón: los errores del patrón se ven con la vista previa o ya reautenticado | Solo describe la pantalla |
| **C6** | 16.18 | Los borradores salen con el **código real** del cliente: `OV-PRUEBA-F1-2612-001`, `OV-PRUEBA-F2-2612-001` y `OV-PRUEBA-F1-2612-002` (no `CODIGO1`/`CODIGO2`, que son solo las muestras de la vista previa) | «`OV-CODIGO1-aaMM-001`…» |
| **C7** | 17.10, 17.33, 18.10, 18.13, 18.15 | Si `PRUEBA-FARM 1` tiene la exención estatal del libreto 13/14F, su IVU es 1 % (no 11.5 %): `PRUEBA-C × 4` = 12.00 + **0.12** = 12.12 (no 13.38). Los libretos 17 y 18 suponen una FARM 1 sin exención, pero el 14F la deja vigente | Subtotal 12.00, IVU 1.38, total 13.38; F1 «11.5 % del subtotal» |
| **C8** | 18.3 y tabla de puertas | `sales.fieldtrack` (puerta «Ruta de visitas») también lo tienen **Ventas 2** y **Oficina** (porque el rol Ventas y Oficina traen `sales.create`) y el Supervisor. La tabla de 18 solo menciona «Ruta de visitas» para Ventas 1 | Ventas 2 y Oficina «sin» esa puerta |
| **C9** | 19.17 y Anexo A | **Quien cierra la jornada al cerrar sesión es la app** (`AuthContext.closeFieldRouteForLogout` llama a `/sessions/{id}/end` antes de `/auth/logout`); el servidor **no** la cierra por sí solo: probado con `logout` 204 y la jornada seguía abierta | «Cerrar sesión cierra la jornada» (pasaba por el API) |
| **C10** | 19.22 | «Órdenes de venta 1 y el total de R1» solo vale en una base limpia del día; en una base donde Ventas 1 ya hizo otras órdenes ese día, el informe cuenta todas (aquí 15 y 201.47) | Órdenes 1 |
| **C11** | Anexo B (19, «solo por API») | «Ya tienes una jornada abierta. Vuelve a intentarlo.» (409) **no se reproduce en secuencia**: abrir otra jornada con una abierta devuelve 200 y la anterior pasa a `AUTO_CLOSED` («Se cerró sola»). Solo saldría en una carrera de dos inicios a la vez | 409 |
| **C12** | 20.5 a 20.18 | Los días y tramos suponen el 10/12/2026; el 8/12/2026 salen **85, 19, 89, 70, 38 y 13 días** (en lugar de 87, 21, 91, 72, 40 y 15) y por eso en antigüedad la `2026-9004` cae en «61–90» (61–90 = **650.00**, «Más de 90» = **0.00**, no 500.00 y 150.00). Los importes, los conteos y las decisiones («Avisa», «Bloquea», «Sigue») coinciden | 87, 21, 91, 72, 40, 15; 61–90 = 500.00 y > 90 = 150.00 |
| **C13** | 20.25 | Desde el Lote 258 el 422 de Ventas 1 trae `canRequestAuthorization = true`: la ventana **sí** ofrece «Pedir autorización» (lo dice el libreto 21.3). El texto de 20.25 («No hay botón «Autorizar y solicitar»… solo «Volver a editar»») ya no es completo | Solo «Volver a editar» |
| **C14** | 21.5, 21.17 | Los textos «Ya hay una solicitud de autorización pendiente para esta orden.» y «El cliente tiene una promesa de pago vigente hasta el …; le quedan …, que no alcanzan para esta orden.» **los arma la pantalla** a partir de datos del 422: el título del API sigue siendo «El cliente tiene 345.00 vencido (la factura más vieja lleva 85 días).» con `pendingRequestId`, `activeAuthorization`, `activeAuthorizationValidUntil` y `activeAuthorizationRemaining` (296.97) | Los dos textos como mensaje del 422 |
| **C15** | 21.33 | Intentar autorizar una solicitud **vencida** (409 «La solicitud de autorización caducó…») **ya la deja «Caducada»**: «Ejecutar ahora» después responde «Ninguna solicitud de autorización por caducar.» y el aviso «caducada» llega igual. Para ver «1 solicitud(es) de autorización caducada(s).» hay que correr el trabajo sin intentar autorizar antes. Además la asignación de permisos (`PUT /users/{id}/permissions`) y la de tope exigen **reautenticar (AAL2)** | No lo menciona |

### 3.3 Condición de la base o del ambiente

| # | Paso | Condición | Efecto |
|---|---|---|---|
| B1 | Preparación | El script informa «Categorías de producto activas: 0» y «recepción PUTAWAY = Con acomodo; posiciones activas: 10» (OJO del script) | Se creó la categoría `BOXES`; las existencias iniciales se ajustaron por «Encontrado» (el motivo `OPENING_BALANCE` lo asigna el sistema) |
| B2 | 17.4 y 17.28 | Sin correo, el login del portal no puede mandar «Confirmar esta computadora»: responde `browser_confirmation_required` con `browser.devLink` (solo en desarrollo) y `message` «No se pudo enviar el correo de confirmación.». Un segundo intento con la **misma** marca de navegador antes de unos minutos responde `sent:true` sin enlace (anti-saturación) | Se usó marca de navegador nueva para repetir la confirmación (17.28) |
| B3 | 20.1 a 20.38 | Hoy es 2026-12-08 | Ver C12 |
| B4 | 21.7 | `EMAIL` sin configurar | Todo `EMAIL` queda `SKIPPED` (esperado) |

---

## 4. Detalle por libreto

### 4.1 Libreto 14 — modificaciones (Lote 249)

Los 63 pasos salieron como el libreto (62 ✔, 14.63 P). Confirmado con respuesta del API: vista previa sin escribir nada, historial con quién autorizó y cómo (`MODIFY`/`ADDITION`, «Por teléfono»), diferencia de totales (+3.35: el libreto suma 3.00 × 1.115 = 3.34; el API redondea el IVU por línea), evidencia obligatoria y archivo repetido (409), reversa mínima («se deshace solo `EMP-00003`»; al bajar a 1 también `EMP-00002`), kárdex «Ajuste» +2 «Reversa de recolección», empaque (`REOPENABLE`; 422 sin reabrir, 403 sin permiso, 200 con el Administrador; la recolección se deshace entera, `EMP-00004` «Eliminada», orden «Solicitada» con 3 reservadas — igual que la vuelta pasada, L12), «Reabrir el empaque» suelto (400 sin motivo, 200 con motivo) y «Unir al envío» (422, 403, 400, 200), «ya salió completa» y «ya facturada» (422 con su texto; en edit-options `mustUseAddition`), adición `OV-00009` («Solicitada», reservada, sin firma), facturación de la adición aparte (`FAC-00002`, «OV-00013 (adición de OV-00001 · complementa FAC-00001)») y el `.iif` (MEMO «OV-00013 (adición de OV-00001 · FAC-00001)»; el archivo es Windows-1252), segunda aprobación completa (pendiente, 409 con otra pendiente, 403 misma persona, 400 rechazar sin nota, 409 si la orden cambió, retirar), IVU manual (403 sin `sales.tax`, 400 fuera de rango o sin motivo, solo cambia esa línea, la exención de la otra se conserva, «Quitar IVU manual»), facturar al solicitar (`ON_REQUEST`; M7 sin despachar facturada) y no deshacer una recolección facturada (409).

### 4.2 Libreto 16 — numeración
Ejemplo en vivo (`PO-2026-00001`), los cinco errores a propósito con el texto y el campo exactos (preview y `PUT`), orden de compra nueva `PO-2026-00001`, `OV-{client}-{yy}{MM}-###` con `reinicio MONTH` (los borradores salen por cliente), siguiente número 100 → 409/400, AAL2 (403) y «Restablecer» (vuelve a `PO-#####`, siguiente 1, y `OV-#####`). La factura sigue `FAC-#####` (admite `{client}`); la «Factura del cliente (del envío)» es `FCL-#####`.

### 4.3 Libretos 17 y 18 — portal y app
**Portal:** confirmación de computadora (enlace de un solo uso: la segunda vez 400 «El enlace no es válido o venció…»), inscripción y verificación del MFA, 4 usuarios de portal, cada cliente ve **solo** sus facturas y pedidos (404 «Factura no encontrada.» / «Orden de venta no encontrada.» para lo ajeno o inexistente; en inglés «Sales order not found.»; 403 `portal_scope` en la ruta del personal; 405 al escribir en «Mis pedidos»), Almacén vacío, Mensajes (una conversación por persona; el administrador contesta y el cliente ve la respuesta), «Solo lectura» (403 al crear y al ver el valor), cambiar de cliente, suspender/reactivar (401 igual que contraseña mala) y restablecer MFA, quitar computadoras de confianza, y «Mis pedidos» completo (borrador oculto, solicitada, parcial, despachada, cancelada sin comentario interno, filtros, búsqueda, fechas). **App:** las 7 sesiones entran por `driver-app/auth/login`; puertas por permisos = tabla del libreto 18 (con el extra de C8); Editor de clientes y Solo avisos 403 «Su usuario no tiene acceso a la app móvil en ninguna compañía.»; usuario de portal 401 «Los usuarios de portal se autentican en el portal de clientes.»; pedido de 4 pasos, backorder (faltante 354 de 500), contraseña mala 400, enviar, «Mis pedidos», Consulta 403.

### 4.4 Libretos 19, 20 y 21
**19:** jornada TRACK y CHECKIN con coordenadas simuladas (visita manual actualiza la ubicación, segunda a 44 m, sugerida no la actualiza, `nearby`, salida, terminar), informe (3 jornadas, 5 visitas, 3 clientes, km 0.04 sin «aprox.» y 3.07 «aprox.», salida «estimada», filtro por ruta, cobertura 2 de 2 asignados + 1 «otro», períodos inválidos), permisos y los 14 mensajes del Anexo B. **20:** simulación y confirmación del reporte (8 filas, 6 externas, 1 sin emparejar, 1 crédito; saldo 890.50, créditos 20.00, vencido 810.50, total 870.50 que cuadra), «Por confirmar» (2 facturas; marcar una → `PAID_QB`), conciliada (copia con `FAC-00003` a 9.04 → «abono parcial»), reemplazo del mismo archivo (`REPLACE_SAME_FILE`), enlazar el nombre sin emparejar a `PRUEBA-OTRA 1`, informe y agrupaciones (CLIENT/ROUTE/CHAIN/REP suman 810.50), filtros, detalle, panel de la ficha, «Nunca» por cliente, modo «Solo avisar» (la orden se solicita y trae `overdue.decision = WARN`), «Bloquear la orden» (422 `overdue_blocked` «El cliente tiene 345.00 vencido (la factura más vieja lleva 85 días).»; Ventas 1 sin override → 403; el Administrador con `overrideOverdue` la solicita y el historial dice «Vencido autorizado por PRUEBA Administrador (vencido 345.00, la factura más vieja lleva 85 días) — prueba»), «Apagado» + excepción de FARM 2 («130.00»), reporte desactualizado (corte hace 15 días: solo avisa) y vuelve a bloquear con el reporte de hoy, y los 14 negativos. **21:** pedir autorización (borrador, sin reservar, `expiresAt` +48 h), 409 al editar, cola con `canAuthorize`/`requiresHigherLimit`, avisos (campana, una por persona), autorizar (historial «Vencido autorizado por … (solicitado por …)») con y sin promesa, promesa consumida («Autorizada por promesa de pago de … (hasta 2026-12-15; usado 3.03 de 300.00)») y que no alcanza (422), rechazar (400 sin motivo, aviso «rechazada» con el motivo, la orden vuelve a borrador), retirar (sin aviso), promesa (6 validaciones, una sola vigente, revocar, 409 si ya estaba revocada), tope (400, 422 `overdue_authorization_limit_exceeded` con `kind` ORDER/PROMISE, monto igual al tope pasa, **no se acumula**, el Supervisor con tope no se autoriza a sí mismo y sin tope sí), 6 + 6 negativos por API, caducidad (simulada) y el trabajo `SALES_AUTH_EXPIRY`, aviso sin duplicados con Ventas 2 en los dos grupos (una fila por persona y canal) y la sesión de la app.

### 4.5 Comparación con la vuelta anterior (2026-12-01 y 2026-12-04)

| Qué se ejecutó entonces | Ahora | Veredicto |
|---|---|---|
| Libreto 14 (63 pasos; 59 ✔, 2 ✘ de libreto, 2 P; con 14C en la 2.ª vuelta) | 62 ✔ y 1 P (14.63) | **Sin regresión.** Misma conducta en reversa mínima, empaque, adición, segunda aprobación, IVU manual y facturación al solicitar |
| S1 a S4 (observaciones de producto) | S2 («Supervisor sin `pulse.attention` ve 403 en Atención»): **resuelto** (el script le da el permiso; `analytics/attention` 200). S3 («Arriba de un monto»): **igual** (P8). S4 (vista previa de precio sin bloqueo): **igual** (P9) | Sin regresión |
| S5 (el envío de un empaque lleva `FAC-0000N`, mismo formato que la factura) | **Resuelto**: ahora `FCL-00004` (`NUMBERING` Lotes 250 a 253) | Mejora |
| S6 (`GET /orders` 403 sin módulo) | No comparable (mi base conserva `LTL_GROUND`) | — |
| L8 («adiciones abiertas» no provocable) | Provocado (C4) | Mejora de cobertura |
| «403 sin mensaje» en 14.29 y 14.62 | Ahora con mensaje (C2) | Cambio de comportamiento a favor; texto del libreto desactualizado |
| Portal y app (2026-12-04): factura ajena 404, `portal_scope` 403, suspender 401, restablecer MFA, app 7 usuarios entran, Editor/Solo avisos 403, portal en la app 401, Consulta/Almacén no crean pedido 403, contraseña mala 400 | Igual en todo | **Sin regresión** |
| Lote 255 («Mis pedidos»), Lotes 256 a 258: no se habían ejecutado | Ejecutados por primera vez por el API | Nuevos: 1 ✘ de libreto (17.8) y las observaciones P1 a P9 |

---

## 5. Guía de verificación en pantalla (lo que quedó P o con parte visual)

Contraseña de los usuarios: la genérica de la sección 1.1 del libreto. Entre paréntesis, el paso.

1. **Numeración** (16.3, 16.5, 16.7, 16.24): leyenda de comodines con ejemplos de hoy, ayuda del «?» solo con los comodines que admite cada documento, «Descartar», y en inglés los errores de la vista previa (P1: saldrán en español).
2. **Morosidad / ficha / Ajustes** (20.2, 20.6, 20.19, 20.20, 20.22, 20.25, 20.27, 20.39): título del acordeón «Externas (…)» (P2), ayudas de los encabezados, tarjetas con signo `$`, botón «Autorizar y solicitar» solo para quien tiene el permiso, aviso «Es solo un aviso: la orden sigue.», «Exportar a Excel» (hojas Resumen, Grupos, Clientes, Facturas, Créditos, Pendientes) e «Imprimir».
3. **Autorización con vencido** (21.3 a 21.38): ventana «Solicitar la orden», «Pedir autorización», chip «Pendiente de autorización», «Vence en N h», cola con «Puede autorizarla» / «Requiere un tope mayor» y encabezado «Su tope de autorización», diálogos de autorizar y rechazar, interruptor de la promesa, panel «Promesa de pago» (usado/le quedan), sección «Tope de autorización de ventas con vencido» y «Horas para que caduque…».
4. **Modificar orden** (14.2, 14.6, 14.9, 14.25, 14.26, 14.30, 14.34, 14.38, 14.43, 14.63): cuatro pasos, vista previa («Qué pasa en el almacén»), recuadros rojos «No se puede registrar así:», avisos de «ya salió completa» / «ya está facturada», pestaña «Por aprobar», etiqueta «Modificación pendiente».
5. **Ruta del vendedor** (19.20 a 19.29, 19.40): pestaña entre «Movimiento de productos» y «Gráficos», tarjetas de totales, tabla de jornadas con «aprox.» y «estimada», detalle con el **mapa** (4 puntos de camino y 4 visitas numeradas en la jornada `c9ff9134…` de hoy), cobertura, Excel e imprimir.
6. **Portal** (17.2, 17.9, 17.13, 17.19, 17.31, 17.44): pantalla de entrada, menú (arriba / abajo a 360 px), informes «Facturas y saldo» con Excel/CSV/PDF, Ajustes, «Mis pedidos» en tarjetas a 360 px.
7. **App móvil** (18.1, 18.9, 19.2 a 19.18 y 21.35 en teléfono): todo lo que exige teléfono, GPS real, huella, firma con el dedo, modo avión y la sugerencia «¿Registrar la visita?» en segundo plano **no se probó** (marcado NE o P).
8. **Idioma, tema y 360 px** de todas las pantallas nuevas (14.63, 16.24, 17.31, 17.44, 19.40, 20.39, 21.38).

---

## 6. Dónde están las evidencias

Carpeta de trabajo (temporal, fuera del repositorio): `/tmp/claude-0/-home-user-teikem/b768e90b-5e9d-52c0-96bf-5aacc6644880/scratchpad/lib3/`

- `llamadas.jsonl`: bitácora de 1051 llamadas (paso, usuario, método, ruta, cuerpo, código HTTP y respuesta).
- `resultados.jsonl`: una línea por paso con la marca y la observación (la base de las tablas de esta sección y del anexo).
- `tk.py` y `run*.py`: los guiones (cliente HTTP con inicio de sesión, reautenticación AAL2, portal con confirmación y MFA, y un guion por bloque). `sw.json` es el `swagger.json` del API usado para armar las llamadas.
- `14.35.iif`: el archivo de QuickBooks que devolvió el API en 14.35. `PRUEBA-facturas-abiertas-conciliada.csv`: la copia editada de 20.9.
- Base `Teikem_lib3` (SQL Server local, `sa`) queda con todo lo creado; el API (puerto 5082) **está apagado**.

La carpeta se puede perder al reiniciar; si hace falta conservarla, hay que copiarla a un lugar fijo.

---

## Anexo — Resultado de cada paso

### Libreto 14

| Paso | Marca | Observación |
|---|---|---|
| 14.1 | ✔ | Solicitada, se puede modificar, sin historial |
| 14.2 | ✔ | edit-options trae Pedido/Recolectado/Empacado/Salió/Facturado/Mínimo |
| 14.3 | ✔ | «Modificar orden» paso Líneas: cambios QTY de C 10→12, B 2→1 y ADD de PRUEBA-A × 1 aceptados en la vista previa (14.6) |
| 14.4 | ✔ | 400/400/400: Indique quién autorizó el cambio en el cliente. \| Indique cómo autorizó el cliente (por teléfono, por correo, en persona o por mensaje). \| Indique el motivo de la modificación. |
| 14.5 | ✔ | 400 La fecha de la autorización no puede ser futura. |
| 14.6 | ✔ | vista previa 200; la orden no cambió (total 51.29) |
| 14.7 | ✔ | Total después − antes = 3.35 (esperado 3.00 × 1.115 = 3.34) |
| 14.8 | ✔ | n.º 1 aplicada; C 12, B 1, A 1 todo reservado; total 54.64 |
| 14.9 | ✔ | 1 fila n.º 1 tipo MODIFY registró PRUEBA Oficina autorizó PRUEBA Cliente canal Por teléfono totalBefore 51.29→54.64 |
| 14.10 | ✔ | 400 Indique al menos un cambio. |
| 14.11 | ✔ | vista previa 200 con el bloqueo; guardar 422 «No se pueden quitar todas las líneas: para eso cancele la orden.» |
| 14.12 | ✔ | Ventas 1 sin sales.modify; guardar → 403 |
| 14.13 | ✔ | Ventas 2 sin sales.price; al mandar unitPrice 4.00 el servidor: HTTP 403 Cambiar el precio exige el permiso de precios (sales.price). |
| 14.14 | ✔ | Ventas 1 con sales.price: línea unitPrice 4.0 isManualPrice True resolvedUnitPrice 5.0 |
| 14.15 | ✔ | guardar → 403 «Cambiar el precio exige el permiso de precios (sales.price).»; la vista previa respondió 200 (ver S4) |
| 14.16 | ✔ | 400 «Adjunte la evidencia de la autorización del cliente (captura del correo o del mensaje): es obligatoria para este cliente.» |
| 14.17 | ✔ | n.º 2 aplicada con evidencia; reutilizar el archivo → 409 «Ese archivo ya respalda otra modificación: adjunte otro.» |
| 14.18 | ✔ | guardado {"approvalMode": "NONE", "attachmentRequired": false, "approvalFromClient": false, "attachmentFromClient": false} |
| 14.19 | ✔ | Recolectada: se puede deshacer (REVERSIBLE) para EMP-00002 y EMP-00003; Pedido 6, Recolectado 4, Mínimo 0.0 |
| 14.20 | ✔ | vista previa: se deshace solo EMP-00003 (E2b) |
| 14.21 | ✔ | n.º 1 aplicada |
| 14.22 | ✔ | Pedido 3 = recolectado 2 + reservado 1, backorder 0; EMP-00002 Recolectada y EMP-00003 Eliminada («Deshecho») |
| 14.23 | ✔ | Ajuste +2 motivo «Reversa de recolección»; PRUEBA-C en mano 197.0 reservado 14.0 |
| 14.24 | ✔ | vista previa: ahora se deshace EMP-00002 (la que queda); sin bloqueos; no se guardó |
| 14.25 | ✔ | etapa REOPENABLE («Empacada: se puede reabrir»); Oficina sin reopenPack; mínimo 4 (0 reabriendo); guardar sin reabrir 422 «PRUEBA-C está en el empaque EMP-00004: para cambiarla marque «Reabrir el empaque»…»; marcando reabrir 403 «Reabrir el empaque exige el permiso warehouse.reopen-pack.» |
| 14.26 | ✔ | vista previa 200 con bloqueo «PRUEBA-C está en el empaque EMP-00004: para cambiarla marque «Reabrir el empaque» (permiso warehouse.reopen-pack).»; guardar 422 |
| 14.27 | ✔ | aplicada n.º 1; recolección Eliminada (deshecha entera), orden Solicitada con 3 reservadas (igual que la 1.ª ejecución: L12) |
| 14.28 | ✔ | sin motivo 400 «Indique el motivo para reabrir el empaque.»; con motivo 200, queda «Recolectada» |
| 14.29 | ✔ | sin permiso 403 «No tiene permiso para esta acción.»; no empacada 422 «La recolección EMP-00005 no está empacada.» |
| 14.30 | ✔ | edit-options mustUseAddition=true, canAddition=true, orderBlocker «La orden ya salió completa: solo se le puede añadir con una orden interna de adición.»; guardar 422 con el mismo texto |
| 14.31 | ✔ | adición OV-00009 de OV-00008: Solicitada, reservada 2, sin firma; la madre lista la adición y su historial trae una fila ADDITION |
| 14.32 | ✔ | Oficina 403 «No tiene permiso para esta acción.»; Administrador 422 «Solo se puede cancelar una orden en borrador o solicitada que no se haya despachado.». «adiciones abiertas»: NE (ver nota) |
| 14.32 (variante) | ✔ | orden Solicitada con adición abierta, cancelar: 422 «La orden tiene adiciones abiertas (OV-00011): cancélelas o despáchelas antes de cancelar esta.» |
| 14.33 | ✔ | sin reabrir 422 «EMP-00007 ya está empacada: marque «Reabrir el empaque» (permiso warehouse.reopen-pack) para unir esta recolección a su envío.»; Almacén con reabrir 403 «Reabrir el empaque exige el permiso warehouse.reopen-pack.»; Admin sin motivo 400 «Indique el motivo para reabrir el empaque.»; con motivo 200 (maestra EMP-00007) |
| 14.34 | ✔ | mustUseAddition; guardar 422 «La orden ya está facturada: solo se le puede añadir. Quitar o bajar se hace con una nota de crédito.»; facturas de la orden ['FAC-00001'] |
| 14.35 | ✔ | adición OV-00013 facturada aparte en FAC-00002; descripción «OV-00013 (adición de OV-00001 · complementa FAC-00001) · PRUEBA-C PRUEBA PRODUCTO C» |
| 14.35 (iif) | ✔ | MEMO del TRNS de FAC-00002: «OV-00013 (adición de OV-00001 · FAC-00001)» (archivo en Windows-1252) |
| 14.36 | ✔ | ALWAYS guardado; ABOVE_AMOUNT sin monto → 400 «Con «Arriba de un monto» (ABOVE_AMOUNT) indique un monto mayor que 0.» (libreto dice «Sobre un monto»: ver S3) |
| 14.37 | ✔ | vista previa requiresApproval=true |
| 14.38 | ✔ | n.º 1 queda «Pendiente de aprobar» (PENDING_APPROVAL), la orden sigue en 5 (la etiqueta «Modificación pendiente» es de pantalla) |
| 14.39 | ✔ | 409 «La orden ya tiene una modificación por aprobar (n.º 1): apruébela, recházela o retírela antes de registrar otra.» |
| 14.40 | ✔ | el almacén ve la orden Solicitada con 5 reservadas (no bloqueada); se despachará en 14.47 |
| 14.41 | ✔ | Oficina → 403 |
| 14.42 | ✔ | 403 «La segunda aprobación la da otra persona: quien registró la modificación no puede aprobarla.» |
| 14.43 | ✔ | Supervisor ve 1 por aprobar, incluida OV de M5 |
| 14.44 | ✔ | detalle con antes/después, registró PRUEBA Oficina, autorizó PRUEBA Cliente por Por teléfono |
| 14.45 | ✔ | 400 «Indique por qué se rechaza la modificación.» |
| 14.46 | ✔ | aprobada y aplicada; C 6; registró PRUEBA Oficina, decidió PRUEBA Supervisor de ventas |
| 14.47 | ✔ | aprobar tras despachar 409 «La orden cambió desde que se registró la modificación (se despachó, se facturó, se empacó o se modificó): recházela y registre otra.»; rechazar con nota 200 |
| 14.48 | ✔ | retirada: estatus WITHDRAWN (Retirada) |
| 14.49 | ✔ | devuelto a «No pide» |
| 14.50 | ✔ | cada línea paga 1 %: A 0.1 (10.00×1 %), C 0.06; razón EXEMPT_CLIENT_PARTIAL |
| 14.51 | ✔ | 403 «Falta el permiso 'sales.tax'.»; edit-options.permissions.tax=false (no ve «IVU manual») |
| 14.52 | ✔ | vista previa: A razón MANUAL_OVERRIDE, IVU 1.15 = 2×5.00×11.5 %; C sin cambio (1 %, EXEMPT_CLIENT_PARTIAL) |
| 14.53 | ✔ | «El IVU de la línea debe estar entre 0 y 100 %.» / «Indique el motivo del IVU manual.» (ambos 400) |
| 14.54 | ✔ | A 1.15 (manual 11.5 %), C conserva la exención (1 %: 0.06); total 17.21 |
| 14.55 | ✔ | «Quitar IVU manual»: A vuelve a 1 % (0.1) con la exención; total 16.16 |
| 14.56 | ✔ | guardado ON_REQUEST |
| 14.57 | ✔ | M7 = OV-00017 con PRUEBA-FARMACIA 4 (C × 3, Recogido) creada y solicitada sin despachar |
| 14.58 | ✔ | corrida toma M7 sin despachar: FAC-00003 total 10.04 |
| 14.59 | ✔ | solo se le puede añadir; facturas ['FAC-00003'] |
| 14.60 | ✔ | devuelto a ON_DISPATCH |
| 14.61 | ✔ | 409 «La recolección EMP-00001 ya está facturada (FAC-00001): no se puede deshacer.»; V1 sigue «Despachada» |
| 14.62 | ✔ | 404 «Orden de venta no encontrada.»; PATCH sin autorización 400 «Indique quién autorizó el cambio en el cliente.»; solo sales.create → 403 CON mensaje «No tiene permiso para esta acción.» (libreto dice 403 sin mensaje) |
| 14.63 | P | idioma, tema y 360 px de las ventanas de modificación: solo pantalla |

### Libreto 16

| Paso | Marca | Observación |
|---|---|---|
| 16.1 | ✔ | Consulta sin admin.tenant ni settings.view; GET numbering → 403 «No tiene permiso para esta acción.» |
| 16.2 | ✔ | 26 documentos en grupos ['ACCOUNTING', 'BILLING', 'CLAIMS', 'PURCHASING', 'RENTALS', 'SALES', 'TRANSPORT', 'WAREHOUSE'] |
| 16.3 | P | explicación de comodines (pantalla); el API confirma que la hora del ejemplo es la de la compañía (hora local de Puerto Rico en el ejemplo de 16.11) |
| 16.4 | ✔ | PO: De fábrica PO-#####, Nunca, sin comodines de persona, ejemplo PO-00001 = siguiente real (1) [NP0]; OV: De fábrica OV-#####, admite {client} y {consignee}, ejemplo OV-00018 [NV0] |
| 16.5 | P | ayuda «?» del patrón (pantalla); el API da acceptsClient=false y acceptsConsignee=false para la orden de compra y true/true para la orden de venta |
| 16.6 | ✔ | con reinicio YEAR el ejemplo es «PO-2026-00001» (nota: el código del reinicio es YEAR, MONTH, DAY, NEVER) |
| 16.7 | P | «Descartar» es de pantalla |
| 16.8 | ✔ | vista previa isValid=false campo pattern «El comodín {zz} no existe. Use {yyyy}, {yy}, {MM}, {dd}, {HH}, {mm}, {ss}, {client} o {consignee}.»; guardar 400 «El comodín {zz} no existe. Use {yyyy}, {yy}, {MM}, {dd}, {HH}, {mm}, {ss}, {client} o {consignee}.» |
| 16.9 | ✔ | «Para reiniciar cada año el patrón debe llevar {yyyy} o {yy}.» campo resetPeriod, sugerido NEVER; guardar (con identidad confirmada) 400 igual. (Sin confirmar identidad, el guardado responde antes 403 AAL2) |
| 16.10 | ✔ | «El documento «Orden de compra» no tiene cliente; no puede llevar {client}.» (400 al guardar) |
| 16.11 | ✔ | «Con ese patrón el número queda de 41 caracteres (resuelto: COMPRAS-DEL-ALMACEN1-20261208163639-00001); el máximo es 40.» (400); sin el 1 ya es válido (COMPRAS-DEL-ALMACEN-20261208163639-00001) |
| 16.12 | ✔ | «El patrón debe incluir al menos un '#' para el consecutivo.» / «Carácter no permitido en el patrón: ' '. Use letras, dígitos y - _ / . # @.»; guardar 400 en ambos |
| 16.13 | ✔ | guardado; isFactory=false («Personalizado»); ejemplo PO-2026-00001, siguiente 1 |
| 16.14 | ✔ | PO-… creadas antes del cambio: no había (la primera orden de compra se creó después, ver 16.15) |
| 16.15 | ✔ | orden de compra nueva «PO-2026-00001» (NP1) |
| 16.16 | ✔ | ejemplo «OV-CLIENTE1-2612-001», con códigos de muestra, reinicio sugerido MONTH («Usar «Cada mes»») |
| 16.17 | ✔ | guardado «Personalizado» (perClient=False, nextValue=1, ejemplo OV-2612-001) |
| 16.18 | ✔ | borradores ['OV-PRUEBA-F1-2612-001', 'OV-PRUEBA-F2-2612-001', 'OV-PRUEBA-F1-2612-002'] (cuenta por cliente; usan el código real PRUEBA-F1/F2, no CODIGO1) |
| 16.19 | ✔ | OV-00001 y las demás conservan OV-0000N |
| 16.20 | ✔ | siguiente = 100, ejemplo PO-2026-00100 |
| 16.21 | ✔ | 50 → 409 «El siguiente número no puede ser menor que el último emitido (PO-2026-00099).»; 0 → 400 «El siguiente número debe ser 1 o más.»; sin reautenticar subir/restablecer → 403 «Esta acción requiere reautenticación reciente (AAL2).» |
| 16.22 | ✔ | PO vuelve a PO-##### «Nunca» (siguiente 1: el consecutivo sigue donde iba, antes 100); OV vuelve a OV-##### (siguiente 18) |
| 16.23 | ✔ | Factura FAC-##### admite {client}; «Factura del cliente (del envío)» (FCL-#####, grupo TRANSPORT) es otro documento; las facturas emitidas siguen FAC-0000N |
| 16.24 | P | inglés, oscuro y 360 px: pantalla. Dato del API: los errores de vista previa salen siempre en español (ver hallazgos) |

### Libreto 17

| Paso | Marca | Observación |
|---|---|---|
| 17.1 | ✔ | FARM 1: 3 personas Activo; INT 1: 2 (roles ['CLIENT_OPERATOR', 'CLIENT_ADMIN', 'CLIENT_READONLY']); «Último ingreso»: [None, None, None] |
| 17.2 | ✔ | GET /portal/auth/config (público) 200: {"captchaEnabled": false, "captchaAfterFailures": 3} — la pantalla es P |
| 17.3 | ✔ | 401 «Credenciales inválidas.» |
| 17.4 | ✔ | status browser_confirmation_required; correo enmascarado «t***@cerevelo.com»; en este API sin correo: «No se pudo enviar el correo de confirmación.» + enlace de desarrollo (devLink) |
| 17.5 | ✔ | confirmar 204; abrir otra vez 400 «El enlace no es válido o venció. Vuelva a intentar entrar para recibir uno nuevo.» |
| 17.6 | ✔ | mfa_required con mfaEnrollmentRequired=true; enroll devuelve clave y otpAuthUri (la pantalla del QR es P) |
| 17.7 | ✔ | confirmar el código → 10 códigos de recuperación (no se anotan) |
| 17.8 | ✘ | MFA equivocado en el login del portal: HTTP 401 «Código MFA inválido.» (libreto: 400 «El código no es válido o venció.», que solo existe en el código por correo de onboarding) |
| 17.8 (inscripción con código malo) | ✔ | confirmar la inscripción con un código malo: 400 «Código inválido.» |
| 17.8b | ✔ | con el código bueno (nuevo) entra; «Política de privacidad y términos»: ya aceptados por el script (Legal__RequireAcceptance=false además) |
| 17.9 | ✔ | Inicio: cliente PRUEBA-FARM 1; summary {"totalOrders": 0, "byStatus": [], "recentOrders": []}; capacidades {"companyName": "Advance Solutions", "warehouse": true, "transport": true, "canSeeValue": true, "canCreateProducts": false, "canCreateArrivals": false, "canCreateExits": false, "salesOrders": true} (menú y textos: P) |
| 17.10 | ✔ | FARM 1 ve solo FAC-00001 y FAC-00002 (emitidas); FAC-00001 total 3.03, saldo 3.03, vence 2027-01-07 (emisión 2026-12-08 +30); no ve FI (FAC-00004) ni FARMACIA 4 |
| 17.11 | ✔ | subtotal 3.0 impuesto 0.03 total 3.03; líneas ['OV-00001 · PRUEBA-C PRUEBA PRODUCTO C']; pagos [] |
| 17.12 | ✔ | vencidas 0, pagadas 0 |
| 17.13 | P | El informe «Facturas y saldo» y sus exportaciones (Excel/CSV/PDF) se arman en la app del cliente con la lista de facturas; indicadores del API: {"days": 30, "created": 0, "delivered": 0, "deliveredWithPromise": 0, "onTime": 0, "openNow": 0, "inTransitNow": 0, "failedAttempts": 0, "invoiceBalan |
| 17.14 | ✔ | existencias/productos/movimientos: [(200, 0), (200, 0), (200, 0)] (vacío aunque el almacén tiene existencias propias) |
| 17.15 | ✔ | envíos 0, avisos 0 |
| 17.16 | ✔ | vacío 400 «Escriba el mensaje.»; mensaje enviado 200 |
| 17.17 | ✔ | conversación sin leer (insignia 1, total sin leer {'conversations': 1}); respuesta sale como «PRUEBA Administrador»; solo esta persona tiene conversación (1) |
| 17.18 | ✔ | sin leer {'unread': 1}; mensajes [('PRUEBA Portal FARM 1', 'Hola, esto es una prueba'), ('PRUEBA Administrador', 'Respuesta de prueba')] |
| 17.19 | P | Ajustes (idioma, tema, cambiar de cliente, computadoras de confianza): solo pantalla; datos por API en 17.25 y 17.28 |
| 17.20 | ✔ | perfil: {"fullName": "PRUEBA Portal FARM 1", "email": "teikem+prueba-portal-farm1@cerevelo.com", "roleCode": "CLIENT_ADMIN", "roleLabel": "Admin cliente", "company": {"name": "PRUEBA-FARM 1", "code": "PRUEBA-; PUT nombre 200 |
| 17.21 | ✔ | segunda entrada con la misma computadora (misma marca) y menos de 30 días: login responde status «ok» directo, sin confirmar la computadora ni pedir código |
| 17.22 | ✔ | INT 1 ve solo FAC-00004 (total 13.38: 12.00 + IVU 11.5 % = 1.38; no hay PRUEBA-INT-1, se usó PRUEBA-C × 4); no ve FAC-00001 |
| 17.23 | ✔ | factura ajena 404 «Factura no encontrada.»; ruta del personal 403 «Esta ruta no está disponible para usuarios del portal.» (portal_scope) |
| 17.24 | ✔ | ve ['FAC-00001', 'FAC-00002'] (las mismas que Portal FARM 1); mensajes de otra persona: 0; crear envío 403 «Su usuario solo puede consultar; pídale a un administrador de su empresa que le dé permiso para crear envíos.»; valor del inventario 403 «Su acceso no incluye ver el valor del inventario.» |
| 17.25 | ✔ | entra con PRUEBA-FARM 1; clientes ['PRUEBA-FARM 1', 'PRUEBA-INT 1']; con INT 1 solo ['FAC-00004']; al volver a FARM 1 ['FAC-00001', 'FAC-00002']; nunca mezcla |
| 17.26 | ✔ | suspender 204; login suspendido 401 «Credenciales inválidas.» (igual que contraseña mala); reactivar 204 y entra de nuevo |
| 17.27 | ✔ | restablecer MFA 204 null; el siguiente login (computadora de confianza) pide inscribir MFA otra vez (mfaEnrollmentRequired=true), sin pedir confirmar la computadora |
| 17.28 | ✔ | quitar las computadoras de confianza (2) → [204, 204]; la siguiente entrada vuelve a pedir confirmar la computadora (browser_confirmation_required; enlace de desarrollo, sin correo) |
| 17.29 | NE | requiere teléfono con el APK «Clientes TEST» |
| 17.30 | P | «Cambiar la contraseña» con campos vacíos es validación de pantalla sin llamada; no se cambió ninguna contraseña |
| 17.31 | P | idioma, tema y 360 px: solo pantalla |
| 17.32 | ✔ | FARM 1 ve ['OV-00001', 'OV-00013', 'OV-00016']: V1 «Despachada» total 3.03; no ve OV-00018 (INT 1) ni borradores |
| 17.33 | ✔ | ficha: líneas [('PRUEBA-C', 1.0, 1.0, 0)]; totales 3.0/0.03/3.03; historial []; facturas ['FAC-00001']; campos internos filtrados: [] |
| 17.34 | ✔ | borrador OV-00019: no sale en la lista ni al buscar su número |
| 17.35 | ✔ | OV-00019 «Solicitada» total 12.12; pedido 4 despachado 0; historial ['REQUESTED']; sin facturas |
| 17.36 | ✔ | OV-00019 «Despachada parcial»; despachado 1.0 por despachar 3.0; historial ['REQUESTED', 'PARTIAL']; el filtro «Despachadas parcial» la trae y «Solicitadas» ya no |
| 17.37 | ✔ | OV-00019 «Despachada»; filtro «Despachadas»: ['OV-00019', 'OV-00013', 'OV-00001'] |
| 17.38 | ✔ | OV-00020 «Cancelada»; historial ['REQUESTED', 'CANCELLED'] sin el comentario interno ni quién canceló |
| 17.39 | ✔ | por número 1 resultado; por PRUEBA-C 4; texto inexistente 0; ayer 0; día futuro 0; hoy 5. Exportar (Excel/CSV/PDF): P |
| 17.40 | ✔ | INT 1 ve solo ['OV-00018'] |
| 17.41 | ✔ | ajena y falsa 404 «Orden de venta no encontrada.»; ruta del personal 403 portal_scope; POST/PUT/DELETE [405, 405, 405]; con Accept-Language en: «Sales order not found.» |
| 17.42 | ✔ | Lectura ve los mismos 5 pedidos de FARM 1 que el administrador |
| 17.43 | ✔ | FARM 1 ['OV-00001', 'OV-00013', 'OV-00016', 'OV-00019', 'OV-00020']; INT 1 ['OV-00018']; de vuelta ['OV-00001', 'OV-00013', 'OV-00016', 'OV-00019', 'OV-00020'] |
| 17.44 | P | idioma, tema, 360 px de lista y ficha: solo pantalla (la ficha del API ya trae todo lo que muestra) |
| 17.45 | NE | requiere teléfono (APK «Clientes TEST») |

### Libreto 18

| Paso | Marca | Observación |
|---|---|---|
| 18.1 | P | pantalla de entrada |
| 18.2 | ✔ | login de la app (driver-app/auth/login): los 7 usuarios con acceso entran con status ok, sin segundo paso (la compañía de pruebas locales no lo exige) |
| 18.3 (admin) | ✔ | puertas ['Pedidos', 'Clientes', 'Consignatarios', 'Almacén (consulta)', 'Pulso del día', 'Necesita tu atención']; extras ['Ruta de visitas', 'Órdenes', 'Rutas de hoy', 'Escanear'] |
| 18.3 (almacen) | ✔ | puertas ['Almacén (consulta)', 'Pulso del día', 'Necesita tu atención']; extras [] |
| 18.3 (consulta) | ✔ | puertas ['Clientes', 'Almacén (consulta)']; extras [] |
| 18.3 (oficina) | ✔ | puertas ['Pedidos', 'Clientes']; extras ['Ruta de visitas'] |
| 18.3 (supervisor) | ✔ | puertas ['Pedidos', 'Clientes', 'Pulso del día', 'Necesita tu atención']; extras ['Ruta de visitas'] |
| 18.3 (ventas1) | ✔ | puertas ['Pedidos', 'Clientes', 'Consignatarios', 'Almacén (consulta)']; extras ['Ruta de visitas'] |
| 18.3 (ventas2) | ✔ | puertas ['Pedidos', 'Clientes', 'Almacén (consulta)']; extras ['Ruta de visitas'] |
| 18.4 | ✔ | «Mis pedidos»: el API lista las órdenes de la compañía (20); la pantalla se queda con las 15 que capturó Ventas 1 (filtro del lado de la app, P); «Despachados»: ['OV-00019', 'OV-00018', 'OV-00014'] |
| 18.5 | ✔ | buscar PRUEBA-FARM → 4 clientes (FARM 1 a 3 y FARMACIA 4); FARM 1: forma de pago a crédito, término NET30 (30 días); 1 solo almacén (no pregunta) |
| 18.6 | ✔ | borrador OV-00021 guardado en el servidor (DRAFT) |
| 18.7 | ✔ | catálogo con marca PRUEBA; PRUEBA-C precio 3.0; stock por almacén {"warehouses": [{"publicId": "4b70a0e1-09f1-4928-9056-06c7d3a22c90", "code": "ALM-01", "name": "Almac\u00e9n principal", |
| 18.8 | ✔ | 500 → faltante 354.0 (disponible 146.0), el borrador guarda; al volver a 4 sin faltante |
| 18.9 | P | carrito y «Siguiente»: pantalla (el guardado del paso 2 se comprobó en 18.7 y 18.8) |
| 18.10 | ✔ | Recogido sin cargo (Recogido: sin envío): subtotal 12.00, IVU 0.12, total 12.12 (FARM 1 tiene exención estatal de la preparación: IVU 1 %, no 1.38) |
| 18.11 | ✔ | nombre de quien autoriza guardado; la firma con el dedo es P |
| 18.12 | ✔ | 400 «Contraseña incorrecta.»; sigue DRAFT |
| 18.13 | ✔ | OV-00021 Solicitada total 12.12; awaitingClientApproval=false |
| 18.14 | ✔ | OV-00021 aparece en «Solicitados» con total [12.12] |
| 18.15 | ✔ | la web ve la misma orden: Solicitada, reservado 4, Recogido, crédito 30 días, pidió PRUEBA Ventas 1, autoriza PRUEBA Autoriza |
| 18.16 | ✔ | borrador OV-00022 en «Borradores» con la línea PRUEBA-A × 1; retomable (False); se deja en borrador |
| 18.17 | NE | modo avión: solo teléfono |
| 18.18 | ✔ | el API de la ficha devuelve (para Ventas 1) nombre, código, estatus; contiene 'creditLimit'=False, 'taxId'=False, 'paymentTerm'=True: la pantalla de la app solo MUESTRA nombre/código/dirección/teléfonos/correos/contactos (P) |
| 18.19 | ✔ | Ventas 1 lista consignatarios (['PRUEBA-CONSIGNATARIO 1']); Ventas 2 → 403 (sin locations.read): la puerta no existe |
| 18.20 | ✔ | balances: en mano 172.0 disponible 142.0 = Productos e inventario (172.0/142.0); sin costos: False |
| 18.21 | ✔ | Ventas 2: sus pedidos (filtro de la app) = 1; no incluye OV-00021 de Ventas 1 |
| 18.22/23 (almacen) | ✔ | analytics/attention 200, analytics/pulse 200 |
| 18.22/23 (supervisor) | ✔ | analytics/attention 200, analytics/pulse 200 |
| 18.23 | ✔ | Almacén: analytics/attention 200 y analytics/pulse 200; puertas Almacén (consulta), Pulso y Atención (ver 18.3) |
| 18.24 (oficina atención) | ✔ | oficina atención 403 (sin la puerta) |
| 18.25 | ✔ | Consulta crear pedido → 403 «No tiene permiso para esta acción.» |
| 18.26 | ✔ | Editor de clientes y Solo avisos: 403 «Su usuario no tiene acceso a la app móvil en ninguna compañía.» |
| 18.27 | ✔ | portal en la app 401 «Los usuarios de portal se autentican en el portal de clientes.»; personal en el portal 401 «Credenciales inválidas.» |
| 18.28 | ✔ | Perfil: compañía Advance Solutions; PUT /me/language guarda en/es en el servidor (me.preferredLang); selector de tema y huella: P |
| 18.29 | NE | huella: teléfono |
| 18.30 | NE | idioma/tema/360 px: teléfono |

### Libreto 19

| Paso | Marca | Observación |
|---|---|---|
| 19.1 | ✔ | Ventas 1 y Supervisor sí tienen sales.fieldtrack; Consulta no. Además lo tienen Ventas 2: True y Oficina: True (el libreto no lo menciona) |
| 19.2 | ✔ | la puerta «Ruta de visitas» sale a Ventas 1 (ver 18.3: sales.fieldtrack) |
| 19.3 | ✔ | config: cada 300 s o 100 m (5 min / 100 m); retención 60 días; radio de sugerencia 50 m, parada 3 min, silencio 120 min; sin jornada abierta (active=false) |
| 19.4 | P | aviso de privacidad y «No»: solo pantalla |
| 19.5 | ✔ | jornada abierta TRACK id c9ff9134…; permiso de ubicación y aviso del teléfono: P |
| 19.6 | ✔ | pings: 10 enviados con hora hasta 10 min antes de iniciar → 4 aceptados y 6 inválidos (anteriores al inicio de la jornada); reenviar los mismos → 0 aceptados, 4 duplicados (la subida es idempotente). Caminata real con pantalla apagada: P/NE (teléfono) |
| 19.7 | ✔ | visita FARM 1 registrada: ubicación actualizada=true, sin «Estaba a … m» (distanceToClientM=null) |
| 19.8 | ✔ | segunda visita: «Estaba a 44 m» de la ubicación anterior; ubicación del cliente actualizada |
| 19.9 | ✔ | salida marcada 2026-12-08T20:44:54.3503797 |
| 19.10 | ✔ | visita FARM 2 registrada, ubicación actualizada, sin salida |
| 19.11 | ✔ | con la app a ~11 m de FARM 1: /nearby sugiere PRUEBA-FARM 1; a 1 km: []. (la espera de 3 min y el aviso en pantalla: P) |
| 19.12 | ✔ | visita «Sugerida» sin actualizar la ubicación del cliente |
| 19.13 | P | «No» y silencio de 2 horas: lógica de la app (config suggestCooldownMinutes=120) |
| 19.14 | NE | modo avión: solo teléfono |
| 19.15 | ✔ | jornada terminada (endReason USER), 4 visitas; current: active=false |
| 19.16 | ✔ | jornada CHECKIN; visita FARM 3 con ubicación actualizada; terminada. Pings en CHECKIN → 200 {"accepted": 1, "invalid": 0, "duplicates": 0} |
| 19.17 | P | el cierre al cerrar sesión lo hace la app (llama a /sessions/{id}/end antes de /auth/logout; AuthContext.closeFieldRouteForLogout): el servidor NO cierra la jornada por sí solo al hacer logout (comprobado: logout 204 y la jornada seguía abierta). Se cerró después con /end |
| 19.18 | P | modo inglés de la app: solo pantalla |
| 19.19 | ✔ | R1 = OV-00023 Solicitada total 3.03; sin correo (API sin Brevo) |
| 19.20 | P | pestaña «Ruta del vendedor» entre «Movimiento…» y «Gráficos»: solo pantalla |
| 19.21 | ✔ | informe de 2026-12-02 a 2026-12-08: 3 jornadas; totales {"sessions": 3, "sellers": 1, "visitCount": 5, "clientCount": 3, "locationsUpdated": 4, "km": 3.11, "fieldMinutes": 0, "visitMinutes": 0, "travelMinutes": 0, "orderCount": 15, "orderTotal": 201.47} |
| 19.22 | ✔ | Ventas 1: 3 jornadas; visitas 5 (4 + 1) y «Clientes distintos» 3 como pide el libreto; «Órdenes de venta» da 15 y total 201.47 (no 1 / total de R1) porque en esta base Ventas 1 hizo todas las órdenes de los libretos 14 a 18 el mismo día y el informe cuenta las del día: es dato de la base, no del sistema (R1 = OV-00023 3.03 cae en la jo… |
| 19.23 | ✔ | Persígueme: fin 20:44:54, 4 visitas, 2 clientes, ubicaciones actualizadas 3 (las 3 manuales), km 0.04 sin «aprox.», salida «estimada» (hasEstimatedVisits), ruta PRUEBA-RUTA NORTE; Solo llegadas: km 3.07 «aprox.» (kmEstimated=true). Minutos en campo/visitas/traslado = 0 (la jornada duró segundos) |
| 19.24 | ✔ | detalle: encabezado, camino 4 puntos, 4 visitas numeradas (seq [1, 2, 3, 4]); mapa: P |
| 19.25 | ✔ | 1.ª FARM 1: sin distancia, Manual, Sí, salida marcada; 2.ª: 44 m; FARM 2: Manual, Sí, salida estimada; sugerida: SUGGESTED, No; las órdenes de FARM 1 (R1 y las anteriores del día) suman 5 y cada una cuenta una vez (4 + 0 + 1) |
| 19.26 | ✔ | CHECKIN: km 3.07 kmEstimated=true («aprox.»); camino: 1 puntos (en CHECKIN sí aceptó 1 ping — ver nota); 1 visita |
| 19.27 | ✔ | filtrar por una ruta a la que no pertenece Ventas 1 → 0 jornadas («No hay jornadas en el período») |
| 19.28 | ✔ | Ventas 1: asignados 2 (FARM 1 y 2 vía el representante), visitados 2, faltan 0, cobertura 100 %, otros clientes visitados 1 (FARM 3); totales {'assignedClients': 2, 'visitedClients': 2, 'missingClients': 0, 'coveragePct': 100} |
| 19.29 | P | «Exportar a Excel» e «Imprimir» del informe se arman en la pantalla con los datos de /field/days y /field/sessions (no hay endpoint de archivo) |
| 19.30 | ✔ | «La fecha «desde» no puede ser posterior a «hasta».» / «El período del informe puede ser de hasta 366 días.» (400) |
| 19.31 | ✔ | Ventas 1 (con sales.fieldtrack pero sin sales.analysis.view) → 403 «No tiene permiso para esta acción.»: no ve el informe |
| 19.32 | ✔ | Consulta: informe 200 (tiene sales.analysis.view); puerta de la app: no (ver 18.3) |
| 19.33 | ✔ | 403 «No tiene permiso para esta acción.» |
| 19.34 | ✔ | [(400, 'El modo de la jornada debe ser TRACK (persígueme) o CHECKIN (solo llegadas).'), (400, 'La ubicación no es válida: la latitud va de -90 a 90 y la longitud de -180 a 180.'), (400, 'La ubicación es obligatoria (latitud y longitud).')] |
| 19.35 | ✔ | [(400, 'El origen de la visita debe ser MANUAL o SUGGESTED.'), (400, 'Escoge el cliente de la visita.'), (400, 'La nota de la visita admite hasta 500 caracteres.'), (400, 'La hora de llegada no puede ser futura.')] |
| 19.36 | ✔ | Ventas 2 con jornada de Ventas 1: pings y end → 404 «Jornada '…' no encontrada.» (igual que una inexistente); cliente inventado en jornada abierta → 404 «Cliente '00000000-0000-0000-0000-0000000000aa' no encontrado.» |
| 19.37 | ✔ | «La jornada ya está cerrada.» (409) y «Ya se marcó la salida de esta visita.» (409) |
| 19.38 | ✔ | 400 / 400 / 404 «Jornada '00000000-0000-0000-0000-0000000000bb' no encontrada.» |
| 19.39 | NE | buzón del dueño: sin correo en este API (sin Brevo); en la base no hay envíos de aviso por la ruta del vendedor |
| 19.40 | P | inglés, oscuro y 360 px: solo pantalla |

### Libreto 20

| Paso | Marca | Observación |
|---|---|---|
| 20.1 | ✔ | Admin: ambos; Supervisor: import + analysis.view, sin override; Ventas 1: ninguno (con sales.create); Consulta: analysis.view sin import |
| 20.2 | ✔ | sin reporte confirmado: snapshot.hasData=false (la pantalla dice «Todavía no se ha confirmado ningún reporte…»; tres secciones: P) |
| 20.3 | ✔ | por omisión {'overdueGuardMode': 'OFF', 'overdueGraceDays': 5, 'overdueGraceDaysImmediate': 30, 'overdueMinAmount': 25.0, 'overdueMaxStaleDays': 7, 'authRequestExpiryHours': 48}; WARN guardado |
| 20.4 | ✔ | simulación sin fecha de corte: dryRun=true («No se guardó nada»), cutoffDate = suggestedCutoffDate 2026-12-01 (la más reciente del archivo), acción NEW; sin lote guardado |
| 20.5 | ✔ | corte 2026-12-08; saldo abierto 890.5, créditos 20.0, vencido a hoy sin gracia 810.5 (libreto 810.50 al 10/12; hoy es 8/12: la 2026-9005 de FARM 3 vence 11/25 y ya pasó igual), TOTAL del reporte 870.5 cuadra con las filas (870.5); filas 8, externas 6, sin emparejar 1, créditos 1, conciliadas 0, conflictos 0, vencen distinto 0; por conf… |
| 20.6 | ✔ | externas: 6 facturas con su cliente (origen EXTERNAL) — NOTA: la lista «external» del API trae 7 filas porque incluye la factura sin emparejar (origen UNMATCHED) y el conteo dice 6; sin emparejar: «PRUEBA-DROGUERIA SIN CLIENTE» 1 partida 65.50 desde 2026-10-01; crédito CHK-5001 PRUEBA-FARM 2 20.00 «Payment» |
| 20.7 | ✔ | conciliadas 0, conflictos 0, diferencias de vencimiento 0; «No se esperaban en el reporte» = ['FAC-00003', 'FAC-00004'] (FAC-00003 y FAC-00004: facturas abiertas nunca pasadas a QuickBooks); no se guardó nada |
| 20.8 | ✔ | por confirmar ['FAC-00001', 'FAC-00002'] ninguna marcada por omisión (newState TO_CONFIRM); marcando FAC-00001 → markedPaid=1; «marcar todas» → 2; ninguna → 0 (los textos «1 de N marcadas», P) |
| 20.9 | ✔ | copia con FAC-00003 a 9.04 (total 10.04 − 1.00): conciliadas 1: [{"docNumber": "FAC-00003", "invoicePublicId": "325f88ca-6b40-4574-93e0-a70f99a5355e", "clientPublicId": "1fd348af-f158-4a5b-959d-fe42988bec6c", "clientName": "PRUEBA-FARMACIA 4", "docDate": "2026-12-08", "teikemTotal": 10.04, "openBalance": 9.04, "partial": true, "dueDate… |
| 20.10 | ✔ | confirmado: lote c136a1c8, acción NEW, 0 conciliadas, 6 externas, 1 sin emparejar, 1 crédito, por confirmar 1 + 1 marcada cobrada (FAC-00001), saldo abierto 890.50, créditos 20.00; arriba «Cobros al hoy» (snapshot ageDays 0, stale=false) |
| 20.11 | ✔ | simular el mismo archivo: action=REPLACE_SAME_FILE y replacesBatchPublicId = el lote vigente («El mismo archivo ya se había confirmado: se reemplaza su lote»); no se confirmó de nuevo |
| 20.12 | ✔ | enlazar «PRUEBA-DROGUERIA SIN CLIENTE» → PRUEBA-OTRA 1: 1 partidas del reporte vigente, 0 del historial; la lista de sin emparejar queda en 0 |
| 20.13 | ✔ | por confirmar: ['FAC-00002'] (la otra quedó «Cobrada según QuickBooks»); sin pasar a QuickBooks: ['FAC-00003', 'FAC-00004'] reason NOT_EXPORTED; sin paginación de servidor (todas) |
| 20.14 | ✔ | Saldo abierto 890.50, Por vencer 80.00, Vencido 810.50, Créditos 20.00, Saldo neto 870.50, Clientes con vencido 5 de 5 (igual que el libreto) |
| 20.15 | ✔ | antigüedad: al día 80.00, 1–30 95.00, 31–60 65.50, 61–90 650.00 (300+200+150), más de 90 = 0 (el libreto da 500 y 150 porque supone el 10/12: hoy 8/12 la 2026-9004 lleva 89 días); clientes: FARM 1 345.00 más vieja 85 d «Avisa»; FARM 2 150.00 / créditos 20.00 / neto 130.00 / 89 d; FARMACIA 4 200.00 / 70 d; OTRA 1 65.50 / 38 d; FARM 3 50… |
| 20.16 | ✔ | las cuatro agrupaciones suman 810.50; ROUTE: [('PRUEBA-RUTA NORTE', 495.0, 2), ('NONE', 315.5, 3)]; CHAIN: [('NONE', 810.5, 5)]; REP: [('PRUEBA-REP VENTAS1', 495.0, 2), ('NONE', 315.5, 3)] |
| 20.17 | ✔ | cliente FARM 1 → solo él (345.0); sólo con vencido → 5 (todos tienen); mínimo 300 → FARM 1; 200 → FARM 1 y FARMACIA 4; -5 → 400 «El vencido mínimo no puede ser negativo.» |
| 20.18 | ✔ | detalle FARM 1: abierto 425, por vencer 80, vencido 345, más vieja 85 días (libreto 87 al 10/12); decisión Avisa «El cliente tiene 345.00 vencido (la factura más vieja lleva 85 días).»; facturas [('2026-9001', 85, 300.0), ('2026-9002', 19, 45.0), ('2026-9003', 0, 80.0)] |
| 20.18b | ✔ | FARM 2: créditos 20.00 y 2026-9004 a 89 días (libreto 91) |
| 20.19 | P | «Exportar a Excel» e «Imprimir» (hojas Resumen, Grupos, Clientes, Facturas, Créditos, Pendientes): archivos que arma la pantalla con los datos de /receivables, /clients/… y /pending |
| 20.20 | ✔ | panel «Cuentas por cobrar» de la ficha: vencido 345, por vencer 80, créditos 0, neto 425, más vieja 85, bloqueo Avisar (compañía WARN; cliente INHERIT), gracia 5 (inmediatos 30), mínimo 25, reporte hasta 7 días |
| 20.21 | ✔ | «Nunca»: decisión NONE («Sigue»); vuelve a INHERIT (200). Un valor inválido → 400 «El bloqueo por vencido del cliente debe ser INHERIT, WARN, BLOCK o NEVER.»; editor de clientes (con clients.update) → 200 |
| 20.22 | ✔ | Ventas 1 (clients.read) lee el panel: decisión WARN, vencido 345.0, «El cliente tiene 345.00 vencido (la factura más vieja lleva 85 días).»; FARM 3: NONE (sin aviso); disponibilidad del borrador: overdue.decision=WARN |
| 20.23 | ✔ | OV-00024 Solicitada con el modo «Solo avisar»; ver respuesta: ['overdue'] |
| 20.24 | ✔ | modo BLOCK guardado; columna «Orden nueva»: {'PRUEBA-FARM 1': 'BLOCK', 'PRUEBA-FARMACIA 4': 'BLOCK', 'PRUEBA-FARM 2': 'BLOCK', 'PRUEBA-OTRA 1': 'BLOCK', 'PRUEBA-FARM 3': 'NONE'} |
| 20.25 | ✔ | 422 overdue_blocked «El cliente tiene 345.00 vencido (la factura más vieja lleva 85 días).»; la orden queda Borrador, sin reservar (0.0); availability.overdue.decision=BLOCK, canRequestAuthorization=True |
| 20.26 | ✔ | FARM 3: decision NONE (sin aviso ni bloqueo; pago inmediato con 30 días de gracia); no se solicitó |
| 20.27 | ✔ | Administrador: canOverride=true (panel de la ficha); availability: BLOCK canOverride? None (el botón «Autorizar y solicitar» es de pantalla: P) |
| 20.28 | ✔ | OV-00025 solicitada con overrideOverdue=true (O2); historial: «Vencido autorizado por PRUEBA Administrador (vencido 345.00, la factura más vieja lleva 85 días) — prueba» (consultado en EntityStatusHistory; el API de la orden no expone el historial) |
| 20.29 | ✔ | compañía Apagado + FARM 2 «Bloquear»: FARM 2 → 422 «El cliente tiene 130.00 vencido (la factura más vieja lleva 89 días).» (130.00 = 150 − 20 de crédito); FARM 1 → solicitada sin aviso (esa orden quedó solicitada) |
| 20.30 | ✔ | corte hace 15 días: action REPLACE_SAME_FILE; snapshot ageDays 15 stale=True; Ventas 1 en FARM 1: overdue.stale=true y la orden se solicita (modo BLOCK pero no bloquea con reporte desactualizado) |
| 20.31 | ✔ | reimportado con corte de hoy: stale=false; el bloqueo vuelve: 422 «El cliente tiene 345.00 vencido (la factura más vieja lleva 85 días).» |
| 20.32 | ✔ | Consulta: informe 200, ficha 200; importar 403, enlazar 403, cambiar el bloqueo del cliente 403 (todos 403 «No tiene permiso para esta acción.») |
| 20.33 | ✔ | Ventas 1: informe 403 «No tiene permiso para esta acción.»; sí lee el panel del cliente (clients.read) y recibe el bloqueo al solicitar (20.25) |
| 20.34 (a) | ✔ | 400 «Suba el reporte «Facturas abiertas» (Open Invoices) de QuickBooks en CSV.» |
| 20.34 (b) | ✔ | 400 «El archivo no es el reporte «Facturas abiertas» de QuickBooks: falta el encabezado Type, Date, Num, Name, Due Date y Open Balance.» |
| 20.34 (c) | ✔ | 400 «La fecha de corte no puede ser futura.» |
| 20.34 (d) | ✔ | 400 «La fecha de corte no puede ser anterior al año 2000.» |
| 20.34 (e) | ✔ | 400 «Línea 3: la fecha «13/45/2026» no es válida.» |
| 20.34 (f) | ✔ | 400 «Línea 3: el saldo «abc» no es un número.» |
| 20.35 | ✔ | Ventas 1 con overrideOverdue=true: submit 403 «Falta el permiso 'orders.overdue_override'.», request 403; la orden sigue DRAFT (consulta/informe 403: ver 20.32 y 20.33) |
| 20.36 (1) | ✔ | 400 «Indique el nombre de QuickBooks que se enlaza.» |
| 20.36 (2) | ✔ | 400 «Escoja el cliente de Teikem al que se enlaza el nombre.» |
| 20.36 (3) | ✔ | 404 «Cliente '99999' no encontrado.» |
| 20.36 (4) | ✔ | 400 «Los días de gracia van de 0 a 365.» |
| 20.36 (5) | ✔ | 400 «El monto vencido mínimo va de 0 a 1,000,000 con dos decimales.» |
| 20.36 (6) | ✔ | 400 «La edad máxima del reporte va de 1 a 365 días.» |
| 20.36 (7) | ✔ | 400 «Agrupe por CLIENT, ROUTE, CHAIN o REP.» |
| 20.37 | ✔ | modo OFF y 48 horas; permiso orders.overdue_override quitado al Supervisor y a Ventas 2; sin topes; sin promesa vigente; clientes en INHERIT; sin solicitudes pendientes. Quedan la foto vigente de Morosidad (corte hoy, con la mora de PRUEBA-*) y las órdenes, solicitudes y promesas en el historial |
| 20.37 / 21.36 | ✔ | modo OFF y 48 horas; permiso orders.overdue_override quitado al Supervisor y a Ventas 2; sin topes; sin promesa vigente; clientes en INHERIT; sin solicitudes pendientes (se rechazaron las que quedaban con «limpieza de la prueba»). Quedan: la foto vigente de Morosidad (corte hoy, con mora de PRUEBA-*) y las órdenes/solicitudes/promesas … |
| 20.38 | NE | buzón del dueño: el API de pruebas no manda correo; en este libreto no se disparó ningún aviso |
| 20.39 | P | inglés, oscuro y 360 px: solo pantalla |
| 20.prep (SQL a mi base) | ✔ | FAC-00001 y FAC-00002 marcadas «En QuickBooks» por la Oficina (confirm) y con QuickBooksAt retrasado 2 días por SQL para que cuenten como «anteriores al corte» (el libreto 6 las habría marcado el día anterior) |

### Libreto 21

| Paso | Marca | Observación |
|---|---|---|
| 21.1 | ✔ | foto de hoy (ageDays 0); FARM 1 vencido 345.00 «Bloquea»; modo BLOCK; horas de caducidad 48. Anotado para 21.36: modo ANTES de 20 = OFF, horas 48 |
| 21.2 | ✔ | Ventas 1 y 2 sin el permiso (con sales.create); Supervisor lo recibe como extra (antes ['analytics.view', 'pulse.attention', 'sales.create']); Administrador lo tiene. (La asignación de permisos exige reautenticar: AAL2) |
| 21.3 | ✔ | O3 = OV-00031 total T = 3.03; 422 overdue_blocked «El cliente tiene 345.00 vencido (la factura más vieja lleva 85 días).», canRequestAuthorization=true (sin permiso de autorizar) |
| 21.4 | ✔ | solicitud PENDING; orden Borrador, reservado 0, awaitingAuthorization=true; vence en 48.0 h; total 3.03; nota «El cliente paga el viernes»; vencido 345.0 |
| 21.5 | ✔ | editar → 409 «La orden espera autorización por facturas vencidas: retire la solicitud para editarla o solicitarla.»; solicitar → 422 overdue_blocked «El cliente tiene 345.00 vencido (la factura más vieja lleva 85 días).» (el libreto dice que trae «Ya hay una solicitud de autorización pendiente para esta orden.») |
| 21.6 | ✔ | Ventas 1 con mine=true: 1 (la suya, PENDING); sin mine: 200 1; canApprove=None |
| 21.7 | ✔ | regla «Ventas: orden por autorizar (vencido)» activa con APP y EMAIL, destinatario «Quienes autorizan el vencido y las personas de la ruta del cliente (sin repetir)»; registro: 12 filas sin repetir (12 = 6 personas × 2 canales: Administrador, Supervisor, Ventas 1, Ventas 2 y además teikem+support@ y teikem+admin@, usuarios del seed dem… |
| 21.8 | ✔ | regla con solo campana (APP); EMAIL apagado |
| 21.9 (admin) | ✔ | 1 aviso(s) de OV-00031: Orden OV-00031 por autorizar: PRUEBA-FARM 1 tiene vencido \| PRUEBA Ventas 1 pide autorizar la orden OV-00031 de PRUEBA-FARM 1 por $3.03. El cliente tiene $345.00 vencido (la factura más vieja lleva 85 días). El cliente paga el viernes Caduca el 12/10/2026 4:51 |
| 21.9 (supervisor) | ✔ | 1 aviso(s) de OV-00031: Orden OV-00031 por autorizar: PRUEBA-FARM 1 tiene vencido \| PRUEBA Ventas 1 pide autorizar la orden OV-00031 de PRUEBA-FARM 1 por $3.03. El cliente tiene $345.00 vencido (la factura más vieja lleva 85 días). El cliente paga el viernes Caduca el 12/10/2026 4:51 |
| 21.9 (ventas1) | ✔ | 1 aviso(s) de OV-00031: Orden OV-00031 por autorizar: PRUEBA-FARM 1 tiene vencido \| PRUEBA Ventas 1 pide autorizar la orden OV-00031 de PRUEBA-FARM 1 por $3.03. El cliente tiene $345.00 vencido (la factura más vieja lleva 85 días). El cliente paga el viernes Caduca el 12/10/2026 4:51 |
| 21.9 (ventas2) | ✔ | 1 aviso(s) de OV-00031: Orden OV-00031 por autorizar: PRUEBA-FARM 1 tiene vencido \| PRUEBA Ventas 1 pide autorizar la orden OV-00031 de PRUEBA-FARM 1 por $3.03. El cliente tiene $345.00 vencido (la factura más vieja lleva 85 días). El cliente paga el viernes Caduca el 12/10/2026 4:51 |
| 21.10 | ✔ | cola: «Pendiente» + canAuthorize=true («Puede autorizarla»); resumen {'total': 1, 'skip': 0, 'take': 50, 'canAuthorize': True}; columnas: orden OV-00031, total 3.03, vencido 345.0, antigüedad 85 d, nota, pedida por PRUEBA Ventas 1, vence 2026-12-10T20:51:27.5401642 |
| 21.11 | ✔ | detalle: orden, cliente, total 3.03, vencido al pedirla 345.0, antigüedad por tramos {'current': 80.0, 'days1To30': 45.0, 'days31To60': 0, 'days61To90': 300.0, 'over90': 0}, facturas vencidas [('2026-9001', 85, 300.0), ('2026-9002', 19, 45.0), ('2026-9003', 0, 80.0)]; botones: P |
| 21.12 | ✔ | aprobada: orden Solicitada, reservó 1; historial «Vencido autorizado por PRUEBA Administrador (solicitado por PRUEBA Ventas 1; vencido 345.00, la factura más vieja lleva 85 días) — Paga el viernes; lo hablé con el dueño»; cola APPROVED 1 |
| 21.13 | ✔ | existe «Ventas: autorización de vencido resuelta» (código de evento SALES_AUTH_DECIDED); registro: [('ueba-ventas1@cerevelo.com', 'EMAIL', 'SKIPPED'), ('ueba-ventas1@cerevelo.com', 'APP', 'SENT')]; EMAIL apagado (200); campana de Ventas 1: «Autorización de la orden OV-00031: aprobada» — La solicitud de autorización de la orden OV-00031… |
| 21.14 | ✔ | OV-00032: Supervisor (con el permiso) autoriza con promesa hasta 2026-12-15 por 300.00; orden Solicitada; historial «Vencido autorizado por PRUEBA Supervisor de ventas (solicitado por PRUEBA Ventas 1; vencido 345.00, la factura más vieja» |
| 21.15 | ✔ | promesa vigente hasta 2026-12-15: monto 300.0, usado 0.0, le quedan 300.0 (O4 no consumió la nueva); la dio PRUEBA Supervisor de ventas; nota «Paga el día 15»; historial 1 (estado ACTIVE) |
| 21.16 | ✔ | OV-00033: disponibilidad coveredByAuthorization=true; se solicita sola; historial «Autorizada por promesa de pago de PRUEBA Supervisor de ventas (hasta 2026-12-15; usado 3.03 de 300.00)»; promesa usado 3.03, le quedan 296.97 |
| 21.17 | ✔ | OV-00034: 422 overdue_blocked con el mensaje general «El cliente tiene 345.00 vencido…» y los datos de la promesa (activeAuthorization, validUntil 2026-12-15, remaining 296.97) de los que la pantalla arma «El cliente tiene una promesa de pago vigente hasta el …; le quedan …, que no alcanzan…»; canRequestAuthorization=true; la promesa n… |
| 21.18 | ✔ | 400 «Escriba el motivo del rechazo.» |
| 21.19 | ✔ | rechazada con motivo «Que pague la factura de agosto primero»: solicitud REJECTED; la orden volvió a borrador editable (PATCH 200, awaitingAuthorization=false); campana de Ventas 1: «Autorización de la orden OV-00034: rechazada» — «La solicitud de autorización de la orden OV-00034 de PRUEBA-FARM 1 ($333.30) quedó rechazada. Motivo: Que… |
| 21.20 | ✔ | cantidad grande otra vez → pedir 200; retirar → WITHDRAWN; en la cola «Retirada» (1); la orden vuelve a ser editable; sin aviso al retirar (registro DECIDED 4→4) |
| 21.21 (a) | ✔ | 400 «Indique hasta qué fecha se autoriza al cliente.» |
| 21.21 (b) | ✔ | 400 «La fecha de la promesa de pago no puede ser anterior a hoy.» |
| 21.21 (c) | ✔ | 400 «La promesa de pago puede llegar hasta 365 días después de hoy.» |
| 21.21 (d) | ✔ | 400 «Indique hasta qué monto se autoriza al cliente.» |
| 21.21 (e) | ✔ | 400 «El monto de la promesa de pago debe ser mayor que 0, hasta 100,000,000, con dos decimales.» |
| 21.21 (f) | ✔ | 400 «El monto de la promesa de pago debe ser mayor que 0, hasta 100,000,000, con dos decimales.» |
| 21.22 | ✔ | nueva 200.00 (hasta 2026-12-18) reemplaza a la de 300.00 (ahora REVOKED); una sola vigente; revocada por PRUEBA Administrador |
| 21.23 | ✔ | desde Morosidad: nueva 150.00 vigente y la de 200.00 «Revocada»; Consulta (sin orders.overdue_override): detalle 200 pero crear promesa → 403 «No tiene permiso para esta acción.» (el botón no sale: P) |
| 21.24 | ✔ | revocada con nota «Prueba»: ya no hay promesa vigente (el campo current desaparece: «Sin promesa de pago vigente»); Ventas 1 vuelve a ver el bloqueo 422; revocar otra vez → 409 «La promesa de pago ya estaba revocada.» |
| 21.25 | ✔ | vacío «Indique el tope de autorización.»; 0 y -5 «El tope de autorización debe ser mayor que 0, hasta 100,000,000, con dos decimales.» (400); 1.00 guardado: hasLimit=true, cambiado por PRUEBA Administrador |
| 21.26 | ✔ | Supervisor: canAuthorize=false + requiresHigherLimit=true («Requiere un tope mayor»); Administrador (sin tope): canAuthorize=true; resumen de la cola del supervisor {'total': 1, 'skip': 0, 'take': 50, 'myLimit': 1.0, 'canAuthorize': True} |
| 21.27 | ✔ | aprobar O7 → 422 «El total de la orden (3.03) pasa de su tope de autorización (1.00). Pídale a alguien con un tope mayor.» kind ['ORDER']; la solicitud sigue PENDING; promesa 5.00 → 422 «El total de la promesa (5.00) pasa de su tope de autorización (1.00). Pídale a alguien con un tope mayor.» kind ['PROMISE'] |
| 21.28 | ✔ | con 5.00 → 422 (21.27); con 1.00 (igual al tope) → 200 pasa; revocada 200 |
| 21.29 | ✔ | tope = T = 3.03: Supervisor autoriza O7 y O8 (suma 6.06 > tope): las dos pasan (monto igual al tope pasa; no se acumula); historial «Vencido autorizado por PRUEBA Supervisor de ventas (solicitado por PRUEBA Ventas 1; vencido 345.00, la factura» |
| 21.30 | ✔ | tope 1.00: «Autorizar y solicitar» (overrideOverdue) → 422 «El total de la orden (3.03) pasa de su tope de autorización (1.00). Pídale a alguien con un tope mayor.», la orden sigue Borrador; tras quitar el tope (204, hasLimit=False): se solicita al instante, sin solicitud ni cola; historial «Vencido autorizado por PRUEBA Supervisor de … |
| 21.31 (a) | ✔ | 409 «La orden ya tiene una solicitud de autorización pendiente.» |
| 21.31 (adición) | ✔ | 409 «Solo se puede pedir autorización para una orden en borrador.» |
| 21.31 (b) | ✔ | 409 «El cliente no está bloqueado por facturas vencidas: solicite la orden directamente.» |
| 21.31 (c) | ✔ | 409 «Solo se puede pedir autorización para una orden en borrador.» |
| 21.31 (d) | ✔ | 400 «La nota puede tener hasta 500 caracteres.» |
| 21.31 (e) | ✔ | 403 «Solo quien pidió la autorización (o quien autoriza) puede retirarla.» |
| 21.31 (f) | ✔ | 409 «La orden no tiene una solicitud de autorización pendiente.» |
| 21.31 (sin productos) | ✔ | 409 «La orden no tiene productos: agréguelos antes de pedir autorización.» |
| 21.32 (a) | ✔ | 400 «El estado debe ser PENDING, APPROVED, REJECTED, EXPIRED o WITHDRAWN.» |
| 21.32 (b) | ✔ | 403 «Solo puede ver sus propias solicitudes de autorización.» |
| 21.32 (c) | ✔ | Ventas 1 aprobar 403 «No tiene permiso para esta acción.», rechazar 403 «No tiene permiso para esta acción.»; la solicitud sigue PENDING |
| 21.32 (d) | ✔ | 400 «Escriba el motivo del rechazo.» / 400 «La nota puede tener hasta 500 caracteres.» |
| 21.32 (e) | ✔ | 409 «La solicitud de autorización ya no está pendiente.» |
| 21.32 (f) | ✔ | 404 «Solicitud de autorización no encontrada.» |
| 21.32 (g) | ✔ | sin monto 400 «Indique hasta qué monto se autoriza al cliente.» campos ['grantClient.maxAmount']; fecha de ayer 400 «La fecha de la promesa de pago no puede ser anterior a hoy.» campos ['grantClient.validUntil']; la solicitud sigue PENDING |
| 21.32 (h) | ✔ | Ventas 1 GET 403 / PUT 403 «No tiene permiso para esta acción.» |
| 21.33 | ✔ | ajuste 0/721 → 400 «Las horas para que caduque una solicitud de autorización van de 1 a 720.»; con 1 guarda y la solicitud vence en 1.00 h; antes de cumplirse, «Ejecutar ahora» responde «Ninguna solicitud de autorización por caducar.»; SIMULADO el paso de 1 hora por SQL (no se esperó 1 hora): autorizar la vencida antes de que corra el … |
| 21.33 (ajuste) | ✔ | 0 → 400 y 721 → 400 «Las horas para que caduque una solicitud de autorización van de 1 a 720.»; 1 guarda; la solicitud de OV-00046 vence en 1.00 h |
| 21.33 (nota) | ✔ | OV-00045 (primer intento) quedó autorizada porque el UPDATE de simulación apuntó a una tabla equivocada; se repite con otra orden |
| 21.33 (trabajo) | ✔ | «Ejecutar ahora» con una solicitud ya vencida (simulada): último resultado «1 solicitud(es) de autorización caducada(s).» |
| 21.34 | ✔ | Ventas 2 (autorizadora y apoyo de la ruta) recibe UN aviso ({'admin': 1, 'supervisor': 1, 'ventas1': 1, 'ventas2': 1}); registro: 6 filas, ninguna persona/canal repetida (sin correo: la regla ya solo tiene campana); en la cola de Ventas 2: canAuthorize=true («Puede autorizarla»); solicitud retirada (200) |
| 21.35 | ✔ | con la sesión de la app (driver-app/auth/login): pedido detenido 422 overdue_blocked; pedir autorización 200; «Mis solicitudes» (mine=true) la lista; retirar → WITHDRAWN; volver a pedir y rechazar con motivo en la web → la app lee REJECTED con «Primero que pague la factura de octubre» y «Rechazada por PRUEBA Administrador»; la app no a… |
| 21.36 | ✔ | modo OFF y 48 horas; permiso orders.overdue_override quitado al Supervisor y a Ventas 2; sin topes; sin promesa vigente; clientes en INHERIT; sin solicitudes pendientes. Quedan la foto vigente de Morosidad (corte hoy, con la mora de PRUEBA-*) y las órdenes, solicitudes y promesas en el historial |
| 21.36 (ver abajo) | P | se hace al final |
| 21.37 | NE | buzón del dueño: el API de prueba no tiene correo; en el registro de avisos todo EMAIL salió «SKIPPED» (canal sin configurar) y no hubo ninguno a clientes; avisos a clientes: ninguno |
| 21.38 | P | inglés, oscuro y 360 px: solo pantalla |

### Anexo B, comparaciones y pasos de preparación

| Paso | Marca | Observación |
|---|---|---|
| (0,0) en jornada | ✔ | (0,0): 400 «La ubicación no es válida: la latitud va de -90 a 90 y la longitud de -180 a 180.» (Anexo B dice que (0,0) da ese mismo mensaje) |
| (solo API) hora de llegada fuera de la jornada | ✔ | 400 «La hora de llegada debe caer dentro de la jornada.» |
| (solo API) jornada ya abierta | ✘ | no reproducible en secuencia: iniciar otra jornada con una abierta devuelve 200 y cierra la anterior («Se cerró sola», Anexo A); el 409 «Ya tienes una jornada abierta…» solo saldría en una carrera de dos inicios simultáneos |
| (solo API) más de 200 puntos | ✔ | 400 «Máximo 200 puntos por envío.» |
| (solo API) salida anterior a la llegada | ✔ | 400 «La hora de salida no puede ser anterior a la llegada.» |
| (solo API) salida futura | ✔ | 400 «La hora de salida no puede ser futura.» |
| (solo API) segunda salida (19.37) | ✔ | 409 «Ya se marcó la salida de esta visita.» |
| B 19 (jornada cerrada hace más de 24 h; tiempo simulado por SQL) | ✔ | 409 «La jornada se cerró hace más de 24 horas: ya no recibe puntos ni visitas.» |
| B 20 (archivo vacío) | ✔ | 400 «Suba el reporte «Facturas abiertas» (Open Invoices) de QuickBooks en CSV.» |
| B 20 (cambio grande sin confirmLargeChange) | NE | exige más de 20 facturas abiertas y conciliadas en el lote anterior (más del 30 % que se van): no se armó (solo hay 4 facturas); lo cubren las pruebas automáticas |
| B 20 (más de 10 MB) | ✔ | 400 «El reporte puede pesar hasta 10 MB.» |
| B 20 (más de 50,000 filas) | ✔ | 400 «El reporte trae más de 50,000 filas.» |
| B 20 (reporte sin filas) | ✔ | 400 «El reporte no trae ninguna factura ni crédito abierto.» |
| B 21 (borrar borrador vacío con historial de autorización) | NE | no se puede armar por API: para pedir autorización la orden debe tener productos y vaciarla da 400 «Agregue al menos un producto a la orden.»; borrar una orden con productos da 409 «Solo se puede borrar una orden en borrador que todavía no tiene productos; si ya tiene productos o ya fue solicitada, cancélela.» (el texto «La orden tiene… |
| B 21 (promesa inexistente) | ✔ | 404 «Promesa de pago no encontrada.» |
| B 21 (usuario inexistente) | ✔ | 404 «Usuario no encontrado.» |
| S5 (comparación) | ✔ | envío ORD-00004, número de factura del cliente del envío: FCL-00004 |
