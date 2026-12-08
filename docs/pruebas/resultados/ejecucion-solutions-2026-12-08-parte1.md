# Ejecución de la Parte 1 del libreto de Solutions por el API — 2026-12-08

**Libreto:** `docs/pruebas/libreto-solutions-proceso-y-nuevo.md` (Parte 1: Preparación P.1–P.7 y libretos 1 a 7, más el libreto 15).
**Qué se probó:** el código de `master` en el commit `c14c31c` (Lotes 249 a 258 y mensajes bilingües F8), con el binario `Teikem.Api.dll` compilado el 2026-12-08 20:18 (después de ese commit).
**Dónde:** API de pruebas propio en `http://localhost:5080`, base local **`Teikem_lib1`**, sin correo (`Brevo__ApiKey=` vacío, `Auth__Onboarding__Enabled=false`). Nada contra TEST ni producción, nada de Brevo, nada de QuickBooks real (solo se generaron y leyeron los `.iif`). No se usó `db-reset`. No se creó rama, PR ni commit; no se tocó código de `src/` ni el libreto.
**Cómo:** cada paso por el API, con el usuario que indica el paso, mandando lo mismo que manda la pantalla (se leyó el código de `web-app/src/features/**` y los controladores). Usuarios `teikem+prueba-*` con la contraseña genérica de la sección 1.1.
**Marcas:** ✔ = comprobado con la respuesta del API o con la base · ✘ = no coincide con el libreto · P = «a verificar en pantalla» (resultado visual; si había acción de fondo se ejecutó) · NE = no ejecutado.

> **Lo que se ejecutó y lo que no.** 277 llamadas al API (ninguna 5xx; 236 con 2xx y 41 con 4xx, todas esperadas por ser casos negativos). **No se abrió ninguna pantalla**: todo lo que el libreto describe como texto de pantalla, color, posición de botones, idioma, tema o ancho de 360 px **no está comprobado** y va en la guía de la sección 5. Tampoco se importó nada en QuickBooks. El idioma inglés **sí** se probó en los mensajes del servidor (sección 3.4).

---

## 1. Resumen

| Libreto | Pasos | ✔ | ✘ | P | NE | Notas |
|---|---|---|---|---|---|---|
| Preparación (P.1–P.7) | 7 | 7 | 0 | 0 | 0 | P.4 ya no falla: el script de preparación ahora crea la tasa IVU |
| 1. Productos e inventario | 24 | 19 | 0 | 5 | 0 | |
| 2. Compras: importar de QuickBooks | 17 | 10 | 0 | 7 | 0 | |
| 3. Recibo | 17 | 9 | 3 | 5 | 0 | 3.7, 3.10 y 3.14 igual que el 2026-12-01 (por motivos distintos en 3.7 y 3.10, ver 3.1) |
| 4. Venta con el asistente | 23 | 14 | 0 | 9 | 0 | |
| 5. Recolección y despacho | 14 | 10 | 0 | 4 | 0 | |
| 6. Facturación y QuickBooks | 23 | 19 | 0 | 3 | 1 | 6.15 es QuickBooks Desktop |
| 7. Análisis de ventas | 19 | 11 | 0 | 7 | 1 | 7.17 no autorizado |
| 15. Todo encadenado | 35 | 29 | 2 | 2 | 2 | 15.7 y 15.29 son QuickBooks Desktop |
| **Total** | **179** | **128** | **5** | **42** | **4** | |

**Comparación con la vuelta del 2026-12-01 (mismos libretos):** 2026-12-01 = 135 ✔ / 6 ✘ / 33 P / 4 NE de 178 pasos (P.1–P.6 y los libretos 1 a 7 y 15). Esta vez hay un paso más (P.7) y se contó con más rigor lo que solo se ve en pantalla (más P, menos ✔ en los libretos 1, 4 y 7); el ✘ de P.4 de entonces ahora es ✔. **Ningún paso que antes pasaba dejó de pasar** (ver sección 4).

### Resultado en una línea
**No se encontró ninguna regresión ni ningún error de código** en los Lotes 249 a 258 ni en los mensajes bilingües por lo que toca al proceso de punta a punta de Solutions. Los cálculos (subtotal, IVU con exención parcial, total, reservas, inventario, kit repartido en piezas), los dos archivos `.iif` (factura e interno de compra `PURCHORD`) y las conciliaciones del análisis dieron **exactamente** lo que el libreto espera. Los 5 ✘ son 4 de texto o de condición del libreto/base (ya conocidos del 2026-12-01 o explicados por la base) y 1 repetido de conteo de movimientos del kárdex.

---

## 2. Cómo quedó el ambiente (y en qué se parece o no al del 2026-12-01)

La base `Teikem_lib1` salió de `db-init` (base nueva, sin datos de la compañía real); **no existía una compañía «Advance Solutions»**, así que el script `preparar-datos-libreto.sql` se negaba. Para poder correrlo se hizo, por SQL a mi base:

| Qué | Cómo |
|---|---|
| Compañía | `UPDATE Tenant SET Name = 'Advance Solutions'` sobre la compañía demo (id 1, «Advance Logistics») |
| Almacén | La demo `ALM-01` se renombró `ALM-SOLUTIONS`; se le agregó la posición **`PISO`** (zona Reserva). Quedó «Con acomodo» (`PUTAWAY`) como el real |
| Script de preparación | Corrió sin errores (`sqlcmd -I -f 65001 -b`): 9 usuarios del personal, 4 del portal, 3 roles PRUEBA, 7 clientes, 2 proveedores, módulos, 7 contratos de tarifa `PRUEBA-TARIFA-*`, **tasa IVU 10.5 % + 1 %** y términos aceptados. Sin OJO en usuarios/permisos |
| Categoría | El script avisó «Categorías activas: 0 ← OJO»: se creó `BOXES` por el API (libreto 1 la pide) |
| Plantilla de compras | `PRUEBA-Plantilla compras` (la del paso 11.9) se creó por el API porque el libreto 15 la necesita (`;`, sin encabezado, columnas 1–5, proveedor fijo `PRUEBA-PROVEEDOR 1`) |

**Diferencias del ambiente contra el real del 2026-12-01 (importan para leer los ✘):**
1. Base limpia: contadores de la hoja 1.5 = **SKUs activos 0 · Unidades 0 · Bajo mínimo 0** (el 2026-12-01 eran 41 / 69,900 / 3). Todo se cuenta contra eso.
2. El almacén (demo renombrado) **sí tiene posición de recepción** (`STG-01`) y 8 posiciones de rack vacías. Por eso «Con acomodo» **sí funciona** aquí (se comprobó creando y borrando un recibo ciego `PUTAWAY`: 200) y «Usar posiciones sugeridas» **sí propone** (ver 3.1). En el almacén real no era así.
3. La compañía demo tiene encendidos los módulos `LTL_GROUND`, `COD`, `ANALYTICS`, `RENTAL_EQUIPMENT`, `CUSTOM_FIELDS` y `SYSTEM` (Advance Solutions real no). No afectó a estos libretos.
4. Numeración: es la primera vuelta de esta base, así que los números empiezan en 1 (por eso PI = PO-00003 y FI = FAC-00002, no PO-00005 / FAC-00004).

---

## 3. Hallazgos

### 3.1 ✘ (cinco) — qué pasó de verdad

| # | Paso | Qué se hizo | Respuesta exacta | Qué dice el libreto | Clase |
|---|---|---|---|---|---|
| X1 | 3.7 | `POST /receipts/{REC-00001}/targets/suggest {rowVersion}` en un recibo «Directo a posición» de productos nuevos (`PRUEBA-A`, `PRUEBA-B`) | 200 `"assigned": 2, "withoutSuggestion": 0`; propuso `B01-R01-N1-P0x` (posiciones vacías de rack) | «0 asignadas, 2 sin sugerencia» | **Condición de la base**, no de código: el almacén de esta base tiene posiciones vacías elegibles. El 2026-12-01 el almacén real devolvió 0/2. En el código de `ReceiptService.ApplySuggestedTargetsAsync` no hay cambios desde el 2026-12-01 (solo toca `ReceiptService` el Lote 250 de numeración). Después se puso `PISO` a mano (PUT de cada línea con `targetBinId = 11`) y el recibo se confirmó bien |
| X2 | 3.10 | Lo mismo en REC-00002 (`PRUEBA-C`, `PRUEBA-NUEVO`) | 200 `assigned: 2, withoutSuggestion: 0` | «0 asignadas, 2 sin sugerencia» | Igual que X1 |
| X3 | 3.14 | `POST /receipts/{REC-00001}/confirm {}` con el recibo ya confirmado | **422** «El recibo REC-00001 ya fue confirmado; no se puede modificar.» | «El recibo ya está confirmado.» (el libreto mezcla el texto del botón con el del servidor) | **Texto del libreto** (L1 del 2026-12-01; sin cambio) |
| X4 | 15.9 | `targets/suggest` en el recibo de la compra PI (`PRUEBA-INT-1`) | 200 `assigned: 1, withoutSuggestion: 0` (propuso `B01-R01-N1-P01`) | «0 asignadas, 1 sin sugerencia» | Igual que X1 |
| X5 | 15.24 | Kárdex de `PRUEBA-INT-1` tras despachar I1 | **Dos** movimientos «Despacho» (−10 y −2) en la recolección EMP-00002; suman −12; total 88, reservado 0 | «Un movimiento… por −12» (el texto del paso ya dice «dos… que suman −12»: el criterio del paso se cumple) | **Texto del libreto** (L9 del 2026-12-01; sin cambio) |

### 3.2 Correcciones sugeridas al texto del libreto

| # | Paso | Qué pasa de verdad | Sugerencia |
|---|---|---|---|
| T1 | 3.7, 3.10, 15.9 (y la referencia de la sección 1.1 «Almacén») | «Usar posiciones sugeridas» propone o no según haya posiciones vacías elegibles | Decir «según el almacén, puede asignar o no; si no propone nada, escoja PISO a mano» y no fijar «0 asignadas». El resultado esperado es que, **escoja el sistema o a mano**, cada línea tenga posición y el recibo confirme |
| T2 | 3.14 | El texto del servidor es «El recibo REC-… ya fue confirmado; no se puede modificar.» | Quitar «El recibo ya está confirmado.» del texto de la API (queda solo para el botón) |
| T3 | 6.21 y 11.29 (y «403 sin mensaje» en general) | **Hoy el 403 de un permiso de endpoint trae cuerpo**: `{"title":"No tiene permiso para esta acción.","code":"forbidden"}` (con `Accept-Language: en`, «You do not have permission for this action.»). El de servicio dice «Falta el permiso 'purchasing.receive'.» (3.15) | Cambiar «HTTP 403 sin mensaje» por «HTTP 403 con el mensaje genérico “No tiene permiso para esta acción.”» |
| T4 | 1.10, 1.11, 1.17, 4.18 | Los mensajes que el libreto da «(la pantalla, sin llamada)» **también** los devuelve el servidor, con el mismo texto y HTTP 400 | Opcional: anotar «(y el servidor responde 400 con el mismo texto)» |
| T5 | 5.10 | La tabla de despachos de la orden trae, en el API, estatus «Recolectada» (código `COLLECTED`); el libreto dice «Despachado» | Verificar en pantalla y alinear el texto |
| T6 | H.0 | Para correr el script en `sqlcmd` fuera de Windows hay que dar `-I` (identificadores entre comillas) en cualquier `UPDATE` previo a tablas con índices filtrados; el script mismo corrió sin problema | Sin acción; solo informativo |
| T7 | 6.12 | El aviso «El término «NET30» no tiene nombre en QuickBooks…» sale en `warnings` de la lista por pasar | Coincide con 6.14 (término vacío): anotar que ese aviso es esperado |
| T8 | 15.30 | «Total del mes» sale 102.00 (FARM 1 42.00 «Sin ruta ni vendedor» + INT 60.00) porque aquí no se corrieron los libretos 8 a 14 | Aclarar «el total depende de los libretos anteriores; lo que debe dar 0.00 es la Diferencia» |

### 3.3 Observaciones de código (no son errores del libreto)

Ninguna con severidad. Solo informativas:
- **I1 (informativa).** `GET /api/v1/inventory/balances` ignora silenciosamente un parámetro desconocido (`productPublicId`; el correcto es `productPublicIds`) y devuelve todo; no es un error del producto, pero se puede confundir en pruebas por API.
- **I2 (informativa).** `GET /api/v1/sales-orders/tax-notice` espera `client` (no `clientPublicId`); con el nombre equivocado responde 400 «Indique el cliente.»; coherente con su documentación.
- **I3 (informativa).** Un usuario de Oficina (`sales.quickbooks.export`) puede exportar de nuevo las facturas por pasar (es lo esperado por el libreto 6.21); eso vuelve a marcar la fecha del archivo y sube el aviso «ya habían salido» (FAC-00002 quedó con 2 exportaciones: 15.28 y esta comprobación).

### 3.4 Idioma inglés en el servidor (comprobación extra, mensajes bilingües F8)
Con `Accept-Language: en`: `POST /products {}` → 400 «Invalid data.»; SKU repetido → 409 «A product with that SKU already exists for that owner.»; 403 → «You do not have permission for this action.». Los textos del servidor salen traducidos; el resto del idioma (pantallas) queda en P.

---

## 4. Comparación contra el 2026-12-01: qué cambió

**Posibles regresiones (pasaba y ya no pasa): ninguna.**

Cambios de comportamiento que **no** son regresión:
| Antes (2026-12-01) | Ahora | Lectura |
|---|---|---|
| P.4 ✘: no había tasa de IVU; hubo que crearla a mano | ✔ El script de preparación crea la tasa por omisión (IVU 10.5 + 1) si falta | Mejora |
| «Usar posiciones sugeridas» → 0/2 y 0/1 | → 2/0, 2/0 y 1/0 | Condición del almacén de esta base (ver X1) |
| 403 «sin mensaje» (S2, libreto) | 403 con cuerpo «No tiene permiso para esta acción.» | Mensajes bilingües: cambio de texto, no de código HTTP |
| Contadores 41/69,900/3 | 0/0/0 | Base limpia |
| 3.14, 15.24 (L1, L9) | Igual | Sin cambio |
| 14.x, 12.x, 13.x, 8.x, 9.x… | Fuera de la Parte 1: no se ejecutaron aquí | — |

Lo que **sigue igual de bien**: facturación y `.iif` al centavo (kit repartido a prorrata: −6.67, −5.33, −30.00, IVU −4.83), compra a QuickBooks (`PURCHORD`, −200.00), conciliaciones del análisis en 0.00, simulación del historial (7 líneas, 281.00 «cuadra», 2026-09 140.00 y 2026-10 141.00, 1 cliente y 1 ítem sin emparejar) y las reservas/despachos.

---

## 5. Hoja de seguimiento (documentos que quedaron)

### Productos, ofertas y datos
| Letra | Documento | Estado final |
|---|---|---|
| PA, PB, PC, PN | `PRUEBA-A` (2.00/5.00), `PRUEBA-B` (3.00/8.00), `PRUEBA-C` (1.00/3.00), `PRUEBA-NUEVO` (0.50/1.50, con foto) | Existencia 98, 49, 190 y 40; reservado 0 |
| — | `PRUEBA-INT-1` (2.00/6.00, con foto) | Existencia 88 |
| KIT | Oferta `PRUEBA-OFERTA KIT` con el kit `PRUEBA-KIT1` (12.00: A×2 + B×1) | Vigente; el kit no sale en la lista de productos |
| — | Cadena `PRUEBA-CADENA INT` (cliente `PRUEBA-INT 1`), ruta `PRUEBA-RUTA INT` (titular Ventas 1; vendedor preferido de INT 1: Ventas 1), precio especial `PRUEBA-INT-1` 5.00 (hasta 2027-01-07), exención estatal `PRUEBA-INT-E1` (hasta 2026-12-28) | Vigentes |
| — | Plantilla `PRUEBA-Plantilla compras` | Activa |

### Compras, recibos, ventas, despachos, facturas
| Letra | Documento | Estado final | Usuario |
|---|---|---|---|
| Q1 | PO-00001 (PRUEBA-OC-001, 350.00, PROVEEDOR 1) | Recibida · «Vino de QuickBooks» | Administrador |
| Q2 | PO-00002 (PRUEBA-OC-002, 220.00, PROVEEDOR 2) | Recibida · «Vino de QuickBooks» | Administrador |
| PI | PO-00003 (PRUEBA-INT-OC-1, 200.00) | Recibida · origen «Excel / archivo» · «Exportada, por confirmar» | Administrador |
| R1, R2 | REC-00001 y REC-00002 (de Q1 y Q2) | Acomodado, todo en `PISO` | Administrador |
| — | REC-00003 (de PI) | Acomodado, `PISO` | Administrador |
| — | REC-00004 | Recibo ciego con acomodo (comprobación 3.4) creado y **borrado** (el número se gastó) | Administrador |
| V1 | OV-00001 (PRUEBA-FARM 1; kit 12.00 + C×10; 42.00 + IVU 4.83 = **46.83**) | Despachada («Recogido») | Ventas 1 |
| E1 | EMP-00001 | Recolectada (3 movimientos de salida: C −10, B −1, A −2) | Almacén |
| F1 | FAC-00001 (corrida #1, 46.83) | Emitida y **marcada como pasada a QuickBooks aunque no hubo importación real** (desviación de 6.18, para poder probar 6.18–6.20) | Administrador |
| I1 | OV-00002 (PRUEBA-INT 1; 10 × 5.00 → 12 × 5.00; 50.50 → **60.60**) | Despachada; modificación n.º 1 «Aplicada» (Oficina; autorizó «PRUEBA Cliente INT», Por correo, con evidencia) | Ventas 1 / Oficina |
| EI | EMP-00002 | Recolectada (−10 y −2) | Almacén |
| FI | FAC-00002 (corrida #2, 60.60) | Emitida; en «por pasar a QuickBooks» (exportada 2 veces, sin confirmar: «Todavía no») | Administrador / Oficina |

Contadores finales: SKUs activos **5** (antes 0), unidades totales **465** (antes 0; +390 +100 −13 −12), bajo mínimo **0** (antes 0).

---

## 6. Qué quedó sin ejecutar y por qué

| Paso | Motivo |
|---|---|
| 6.15, 15.7, 15.29 | Importar el `.iif` en QuickBooks Desktop: paso externo de la oficina. En 15.8 y 15.29 se contestó «Todavía no» (la compra queda «Exportada, por confirmar»; FAC-00002 sigue por pasar). En 6.18 **sí** se marcó FAC-00001 como pasada (desviación explicada arriba) |
| 7.17 | «Importar de verdad» el historial: el libreto pide autorización; no se hizo (solo «Simular») |
| Todos los pasos «idioma, tema y 360 px» (1.24, 2.17, 3.17, 4.23, 5.14, 6.23, 7.19, 15.35) y todo lo marcado P | Solo se pueden ver en pantalla |
| 15.22 variante «con entrega» | El almacén demo tiene transporte (`LTL_GROUND`), pero el libreto manda «Retiro» para Solutions: se hizo la variante «Retiro». El empaque con entrega es del libreto 14C |

---

## 7. Guía de verificación en pantalla (los P)

La contraseña de todos los usuarios de prueba es la genérica de la sección 1.1. El API de pruebas se apagó al terminar; para mirar la base `Teikem_lib1` hay que volver a levantarlo sin correo (`scripts/api-para-pruebas.ps1` o las variables indicadas arriba) y la web contra él.

### Con el Administrador (`teikem+prueba-admin@cerevelo.com`)
1. **Almacén → Productos e inventario** (1.1–1.4, 1.18, 1.22): indicadores «SKUs activos» 5, «Unidades totales» 465, «Bajo mínimo» 0. `PRUEBA-A` Total 98 / Reservado — / Disponible 98; `PRUEBA-B` 49; `PRUEBA-C` 190; `PRUEBA-NUEVO` 40 (con miniatura, que al pulsarla se amplía); `PRUEBA-INT-1` 88 (con foto). `PRUEBA-KIT1` **no** debe salir. Abre un producto con movimientos (`PRUEBA-A`): aviso «Unidad, rastreo y dueño no se pueden cambiar…» y SKU en gris (1.6, **no probado por API**); «Dónde está»: una fila `PISO` (1.7). En «Nuevo producto»: «Unidad» = Unidad, «Rastreo» = Ninguno, «Impuesto» = Gravable (1.9).
2. **Contabilidad → Precios y ofertas** (1.20, 1.21): oferta `PRUEBA-OFERTA KIT` con el kit; en la ventana del kit «Suma de las piezas…» 18.00 y «Ahorro» 6.00 (los calcula la pantalla).
3. **Contabilidad → Compras** (2.2–2.6, 2.10, 2.17): tres órdenes (PO-00001 y PO-00002 «Recibida» origen «QuickBooks»; PO-00003 «Recibida» «Excel / archivo» «Exportada, por confirmar»). Pulsa «Importar» con `compras-quickbooks-PRUEBA.csv`: ayudas, selector de origen (3 opciones), «Revisar» apagado sin archivo; con archivo, «Revisar» da «3 órdenes en el archivo: 0 listas, 1 bloqueadas, 2 ya importadas, 0 omitidas.»; «Descargar lo que falta» baja un archivo que nombra `PRUEBA-NOEXISTE`. Cancela.
4. **Almacén → Recibo** (3.1–3.3, 3.8, 3.17): REC-00001/2/3 «Acomodado», «Costo unitario» (2.00 y 3.00 en REC-00001), botón apagado «El recibo ya está confirmado.». En «Nuevo recibo» el almacén de esta base es «Con acomodo»: escoge «Directo a posición». El diálogo de confirmar dice «…cada línea entra a su posición destino, sin tareas de acomodo…».
5. **Contabilidad → Ventas → OV-00001** (4.20 y botones): «Despachada», «Recogido», «Quién autoriza el pedido» con firma, despachos EMP-00001, panel «Facturas y QuickBooks» con FAC-00001. Con **Ventas 1**: el asistente (4.1, 4.2, 4.8, 4.9, 4.11, 4.12, 4.15, 4.17): pestañas «Órdenes/Backorders/Devoluciones/QuickBooks», botón «Con asistente», kit en «Sin marca» (chip «Oferta», «Se pueden armar: 50»), `PRUEBA-C` 500 en rojo «Backorder: 300» («Solo hay 200…»), carrito, pasos 3 y 4, ventana «Confirme con su contraseña».
6. **Contabilidad → Facturación** (6.3, 6.4, 6.23): «Nueva corrida» con Cliente/Desde/Hasta y las dos casillas; corridas #1 y #2 «Aprobada». **Ventas → «QuickBooks»**: FAC-00002 por pasar; «ver datos»; «Exportar a QuickBooks» muestra «Salen todas las facturas por pasar: 1 ($60.60)…»; contesta «Todavía no» (15.27–15.29). «Ver las ya pasadas»: FAC-00001.
7. **Sistema → Impuestos → Simulador** con `PRUEBA-INT 1` y 100: 1.00 con la línea del certificado `PRUEBA-INT-E1`.
8. **Compras → botón «QuickBooks»** (15.4): PO-00003 ya exportada; «ver datos» mostraba `PRUEBA-INT-1` como producto nuevo.

### Con Almacén, Supervisor, Oficina, Consulta
9. **Almacén → Recolección y empaque** (5.1, 5.4, 5.5, 5.14): título y pestañas; ficha de un documento con «Lo que hay que recolectar» y botones «Recolectar»/«Despachar» (no despaches más: ya no hay órdenes abiertas; usa una nueva si quieres ver la ventana «Despachar la orden»).
10. **Supervisor → Análisis → Análisis de ventas** (7.2, 7.10–7.14, 7.19, 15.33, 15.35): abre en «Por ruta»; `PRUEBA-RUTA INT` 60.00 (Titular Ventas 1); «Sin ruta ni vendedor» 42.00; «Total del mes» 102.00; «Diferencia por revisar» 0.00; «Por cadena»: `PRUEBA-CADENA INT` 60.00, «Sin cadena» 42.00, «Diferencia» $0.00; «Movimiento de productos» `PRUEBA-INT-1` 12 vendidas, existencia 88; «Gráficos»: los cinco deben dibujar («Cobertura por producto» puede salir vacío: no hay historial de semanas); «Configuración → Importar historial»: sube `historial-ventas-PRUEBA.csv` y «Simular» (7 líneas, 281.00 «cuadra»). **No pulses «Importar de verdad».**
11. **Oficina → OV-00002 → «Modificaciones»** (15.21): n.º 1 «Aplicada», «Autorizó (cliente)» `PRUEBA Cliente INT`, «Por correo», «Ver detalle» con la evidencia.
12. **Consulta** (1.23, 2.16, 3.16, 4.22, 5.13, 6.22, 7.18, 15.34): sin botones de crear, importar, recibir, despachar, modificar ni cancelar; sin pestaña «QuickBooks» en Ventas; «Solo lectura» en Análisis → Configuración.
13. **Todas las pantallas nuevas** (1.24, 2.17, 3.17, 4.23, 5.14, 6.23, 7.19, 15.35): ES/EN sin recargar, tema claro/oscuro y 360 px sin scroll horizontal.

---

## 8. Detalle de lo ejecutado, por libreto

### Preparación
- **P.1 ✔** 9 usuarios `teikem+prueba-*` y roles (Administrador, Supervisor de ventas, Ventas ×2, Oficina, Almacén, y los 3 `PRUEBA …`). **P.2 ✔** `GET /me` de cada uno: ningún permiso de «Lo que NO debe tener» y todos los de la tabla (Admin 170 permisos). **P.3 ✔** Consulta: `POST /products` y `POST /purchase-orders/import` → 403; lectura 200. **P.4 ✔** `GET /tax/rates`: `IVU` 11.5 % = Estatal 10.5 + Municipal 1. **P.5 ✔** `salesBillingTrigger = ON_DISPATCH`. **P.6 ✔** `GET /notifications/rules` = `[]`. **P.7 ✔** portal de clientes encendido; usuarios de portal activos en FARM 1 y en INT 1 (`GET /clients/{id}/portal-users`).

### Libreto 1
✔ 1.2 (0/0/0), 1.3 (`belowMin` = 4 tras crear), 1.4 (en 4.21: A 100/2/98), 1.5, 1.7 (balance `PISO` 100), 1.8 (PATCH `minQty` 11 → 10, 200), 1.10 (400 «El SKU es obligatorio.» y «El nombre del producto es obligatorio.»), 1.11 (400 «El SKU no admite espacios ni caracteres de control.»), 1.12–1.14 (4 productos creados), 1.15 (**409** «Ya existe un producto con ese SKU para ese dueño.»), 1.16 («foto» 200), 1.17 (**400** «La foto debe ser una imagen JPG, PNG o WEBP.»; la foto anterior sigue), 1.18, 1.19 (+4 SKUs, +4 bajo mínimo, 0 unidades), 1.20 (oferta vigente), 1.21 (kit creado y agregado a la oferta; precio 12.00), 1.22 (`PRUEBA-KIT1` **no** sale en la lista; con `includeOfferKits=true` sí), 1.23 (Consulta: 403 al crear y al editar). P: 1.1, 1.6, 1.9, 1.21 (las sumas 18.00/6.00), 1.24.

### Libreto 2
✔ 2.1 (0 órdenes), 2.7 (**400** «Elija el archivo a importar.»), 2.8 (`totalDocuments 3, ready 2, blocked 1`; 350.00 y 220.00), 2.9 («Falta el producto PRUEBA-NOEXISTE: dé de alta el producto con ese SKU y vuelva a importar.»), 2.11 (PO-00001 y PO-00002 creadas, la tercera bloqueada), 2.12–2.14 (estatus Enviada; notas «Importada de QuickBooks PRUEBA-OC-001. [QB:…]»; líneas A 100 × 2.00 y B 50 × 3.00; `canEdit false`; faltantes `[]`), 2.15 (`ready 0, duplicates 2, blocked 1`; «Ya se importó antes (orden de compra PO-00001); no se vuelve a crear.»), 2.16 (Consulta: 403). P: 2.2–2.6, 2.10 (el API devuelve `missingProducts` con `PRUEBA-NOEXISTE`; el archivo lo arma la pantalla), 2.17.

### Libreto 3
✔ 3.4 (recibo «Directo a posición»), 3.5, 3.6 («Descargando», esperado = recibido, diferencia 0; confirmar sin destino → **400** «Indique la posición destino de PRUEBA-A: el recibo entra directo a posición.»), 3.9 («Acomodado»), 3.11 (Q1 y Q2 «Recibida»), 3.12 (+390: A 100, B 50, C 200, NUEVO 40; bajo mínimo 0), 3.13 («Recepción», `PISO`, «Recibo REC-00001»), 3.15 (Almacén: **403** «Falta el permiso 'purchasing.receive'.»), 3.16 (Consulta: 403). ✘ 3.7, 3.10, 3.14 (ver 3.1). P: 3.1–3.3, 3.8, 3.17.

### Libreto 4
V1 = **OV-00001**, Ventas 1: ✔ 4.3, 4.4 (Crédito, 30 días), 4.5 (borrador `OV-00001`), 4.6 (la oferta del kit sale en el catálogo sin marca, 12.00, `priceSource OFFER`), 4.7 (**50 armables** = min(100 ÷ 2, 50 ÷ 1)), 4.10 (500 de `PRUEBA-C`: disponible 200, faltante 300), 4.13 (`PICKUP`), 4.14 (**42.00 · IVU 4.83 · total 46.83**, «Recogido: sin envío»), 4.16 (firma subida; «PRUEBA Autoriza»), 4.18 (**400** «Escriba su contraseña para enviar el pedido.»; con contraseña mala **400** «Contraseña incorrecta.»), 4.19 (`REQUESTED`, 46.83), 4.20 (`qtyReserved = qtyOrdered`; piezas A 2 y B 1 reservadas), 4.21 (reservado A 2, B 1, C 10; disponible 98/49/190), 4.22 (Consulta: 403). P: 4.1, 4.2, 4.8, 4.9, 4.11, 4.12, 4.15, 4.17, 4.23.

### Libreto 5
✔ 5.2 (documento `OV-00001` «Solicitada»), 5.3 (líneas por pieza, A y B con `kitSku PRUEBA-KIT1`, C 10), 5.6 (**409** «No se puede despachar más de lo reservado: PRUEBA-C tiene 10 reservadas.»), 5.7 (EMP-00001), 5.8 (la orden pasa a «Despachada»; «Retiro» no llama al API), 5.9, 5.10, 5.11 (3 «Despacho», −10/−1/−2, `PISO`, «Recolección EMP-00001»), 5.12 (A 98, B 49, C 190; unidades −13), 5.13 (Consulta: 403). P: 5.1, 5.4, 5.5, 5.14.

### Libreto 6
✔ 6.1, 6.2, 6.5 (corrida #1, 46.83 = total de la orden), 6.6, 6.7 (aprobar sin reautenticar: **403** `aal2_required` «Esta acción requiere reautenticación reciente (AAL2).»), 6.8 (FAC-00001 «Emitida»), 6.9, 6.10, 6.11, 6.12, 6.13, 6.14 (**el `.iif` coincide renglón por renglón**: `!INVITEM`+3 ítems, `!CUST`+`CUST`, `!TRNS/!SPL/!ENDTRNS`, `TRNS INVOICE 46.83`, `SPL` A −2 · 3.335 · −6.67, B −1 · 5.33 · −5.33, C −10 · 3.00 · −30.00, IVU −4.83 `AUTOSTAX`; suma 0.00), 6.16 (sigue por pasar), 6.17 (`alreadyExportedCount 1`, fecha del archivo anterior), 6.18 (confirmar → `marked 1`), 6.19 (histórico con quién y cuándo), 6.20 (**422** «No hay facturas por pasar a QuickBooks.»), 6.21 (Oficina ve y exporta, no aprueba: **403**), 6.22 (Consulta: 403). NE 6.15. P: 6.3, 6.4, 6.23. El `.iif` guardado: `scratchpad/lib1/6.13.iif`.

### Libreto 7
✔ 7.1 (estado con avisos: «7 cliente(s) activo(s) sin representante…», «1 marca(s) sin línea…», «7 clientes activos sin ruta…»), 7.3, 7.4 (tabla de representantes vacía: no hay), 7.5 (**diferencia 0.00**; V1 42.00 en «Sin representante»), 7.6 (línea `PRUEBA` + aviso de marca sin línea), 7.7, 7.8 (existencia `PRUEBA-C` 190; punto de reorden 10), 7.9 (A 2, B 1, C 10; el kit no sale), 7.15 (simulación: 7 líneas leídas y 7 guardables, `reportTotal 281.00 = totalAmount`, Producto 6 líneas 282.00, Descuento 1 línea −1.00, 2026-09 140.00 y 2026-10 141.00, 1 cliente y 1 ítem sin emparejar, `PRUEBA-A/B/C` emparejados, `dryRun true`), 7.16 (**400** «El archivo compras-quickbooks-PRUEBA.csv es un reporte de compras pero se indicó como de ventas.»; y un CSV cualquiera → **400** «…no parece un reporte «Sales by Item Detail» o «Purchases by Item Detail» de QuickBooks (faltan las columnas Type, Date, Qty y Amount).»), 7.18 (Consulta: 403 al importar y al cambiar ajustes). NE 7.17. P: 7.2, 7.10 (los datos de los cinco gráficos vienen; «Cobertura» vacío), 7.11–7.14, 7.19.

### Libreto 15
✔ 15.1 («Bajo mínimo» sí; foto 200), 15.2 («1 listas»: `PRUEBA-INT-OC-1`, `PRUEBA-PROVEEDOR 1`, 1 línea, 200.00), 15.3 (**PI = PO-00003**; «Enviada», origen «Excel / archivo», QuickBooks «Por pasar»; `PRUEBA-INT-1` 100 × 2.00; sin faltantes), 15.4 (aparece en «Pasar órdenes de compra a QuickBooks»; producto nuevo `PRUEBA-INT-1`, costo 2.00), 15.5 y 15.6 (**`.iif` exacto**: `!INVITEM`+`INVITEM PRUEBA-INT-1 6.00 2.00`, sin `!VEND`, `TRNS PURCHORD` «Purchase Orders» −200.00 `PO-00003`, memo «Importada con la plantilla «PRUEBA-Plantilla compras» PRUEBA-INT-OC-1.», `DUEDATE` vacío, `SPL` 200.00 `Inventory Asset` cantidad 100 precio 2.00; archivo `scratchpad/lib1/15.5.iif`), 15.8 («Todavía no» → «Exportada, por confirmar»), 15.10 (PI «Recibida»; el estado de QuickBooks **no** cambió; `PRUEBA-INT-1` 100; unidades +100), 15.11 («1 clientes agregados»), 15.12 (ruta propia, titular Ventas 1, propuesto Ventas 1 «preferido»), 15.13 (cobra 5.00 «Precio especial»; 30 días: sin ámbar), 15.14 (documento «Por vencer» en 20 días, «Respalda exención»; simulador 100 → **IVU 1.00** con certificado `PRUEBA-INT-E1`), 15.15 (aviso «El certificado de exención de IVU de este cliente vence el 12/28/2026 (en 20 días): después se cobrará el IVU.»), 15.16, 15.17 (**50.00 · IVU 0.50 · 50.50**), 15.18, 15.19 (I1 = **OV-00002**; ruta `PRUEBA-RUTA INT`, vendedor Ventas 1, cadena `PRUEBA-CADENA INT`, precio 5.00 `CLIENT_LIST`), 15.20 (vista previa **50.50 → 60.60**, `requiresApproval false`), 15.21 (modificación n.º 1 «Aplicada»; reservado 12; disponible 88), 15.22 y 15.23 (EI = EMP-00002; «Despachada»), 15.25–15.26 (corrida #2, FI = FAC-00002, 60.60), 15.27, 15.28 (**`.iif` exacto**: cliente y producto nuevos, `TRNS INVOICE 60.60`, `SPL` −12 · 5.00 · −60.00, IVU −0.60; suma 0.00; `scratchpad/lib1/15.28.iif`), 15.30 (ruta INT 60.00; diferencia 0.00), 15.31 (`PRUEBA-CADENA INT` 60.00; diferencia 0.00), 15.32 (12 vendidas; existencia 88), 15.34 (Consulta: 403 al modificar, despachar y cancelar). ✘ 15.9, 15.24. NE 15.7, 15.29. P: 15.33, 15.35.

---

## 9. Dónde están las evidencias
Carpeta de trabajo (temporal, fuera del repositorio): `/tmp/claude-0/-home-user-teikem/b768e90b-5e9d-52c0-96bf-5aacc6644880/scratchpad/lib1/`
- `llamadas.jsonl`: bitácora de las 277 llamadas (paso, usuario, método, ruta, cuerpo, código HTTP y respuesta).
- `6.13.iif`, `15.5.iif`, `15.28.iif`: los archivos de QuickBooks que devolvió el API.
- `tk.py`, `l1*.py` … `l15*.py`, `extra1.py`: los guiones. `estado.json`: identificadores de los documentos.
- `api.log`: sin errores ni excepciones.

La base `Teikem_lib1` queda como está (no se limpió nada); el API se apagó por su PID.
