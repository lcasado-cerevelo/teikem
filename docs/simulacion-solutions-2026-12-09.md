# Simulación de ventas de Advance Solutions — ensayo del 2026-12-08 (para la demo del 2026-12-09)

Documento SANEADO: no lleva nombres de clientes, importes reales ni correos de clientes; solo códigos (`C-001`…), conteos y porcentajes. Los datos reales (CSV de QuickBooks), el `config.json`, los reportes con nombres y el guion con nombres viven fuera del repositorio, en la carpeta de trabajo del ensayo (`sim/`).

Qué es: un ensayo completo de lo que Luis hará en su base TEST, hecho sobre `Teikem_TestCopy` (restauración local del respaldo de su TEST). El ensayo repitió, en orden: `db-update` con el binario actual → carga de los maestros reales de Solutions → configuración de ventas → cuentas por cobrar (Lotes 257 y 258) → historial de ventas → réplica de 5 facturas reales → informe de morosidad. Sin Brevo ni correo en ningún momento (API con `Brevo__ApiKey` vacío, puerto 5083, base local).

Un primer ensayo sobre una base nueva (`Teikem_sim`, creada con `db-init`) dio los mismos resultados de carga y sirvió para afinar los pasos; lo que vale es el de la copia de TEST.

---

## 1. Estado de la base TEST de Luis (la copia restaurada)

| Concepto | Valor |
|---|---|
| Compañías | 3: 1 Advance Depot, 2 Advance Solutions, 3 Advance Logistics |
| Usuarios | 22 (10 con membresía en Solutions: admin, almacén, consulta, editor de clientes, oficina, «solo avisos», supervisor, 2 vendedores y el administrador de plataforma) |
| Esquema | **Anterior a los Lotes 256, 257 y 258**: 282 tablas. Le faltaban 9 (`ArImportBatch`, `ArInvoiceEvent`, `ArOpenItem`, `ClientOverdueAuthorization`, `SalesFieldPing`, `SalesFieldSession`, `SalesFieldVisit`, `SalesOrderAuthRequest`, `UserOverdueAuthLimit`), 5 columnas de geolocalización del cliente, `Client.OverdueGuard`, 4 de cobro en `Invoice` y 6 de bloqueo por vencido en `Tenant`, más sus índices, FK y checks (84 cambios en la comparación). Después de `db-update`: 291 tablas. Ya tenía `ClientChain`, `SalesRoute` y la numeración de documentos |
| Solutions: catálogo | 41 productos (marcas ya puestas a mano: ABELLE, YARDLEY, DEPOT…), 8 categorías (PERSONAL CARE, BEAUTY, MONITORS, BOXES, DIABETES, PHARMACY, SUPPORTERS, GLOVES), 2 proveedores `PRUEBA-*`, 7 clientes `PRUEBA-*` |
| Solutions: almacén | `ALM-SOLUTIONS` con zonas PCK, PISO, RSV, STG y posiciones `01-A-1`…; 38 filas de existencia (≈ 1.6 veces las unidades que trae el CSV de QuickBooks de hoy), con su saldo inicial ya cargado (38 asientos) |
| Módulos encendidos | SALES_ORDERS, TAX, BILLING, INTEGRATIONS, PURCHASING, WMS_LOTSERIAL, CATALOG, ANALYTICS, CUSTOM_FIELDS, SYSTEM |
| Impuestos | Tasa `IVU` 11.5 % con componentes `STATE` 10.5 % y `CITY` 1 % (ojo: los códigos son `STATE`/`CITY`, no `ESTATAL`/`MUNICIPAL`); precios sin IVU incluido |
| Ventas | 0 listas de precios, 0 ofertas, 0 representantes, 0 rutas, 0 reglas de aviso, 0 órdenes de venta, 0 facturas; envío sin configurar; bloqueo por vencido en «Apagado» |
| Seguridad | La compañía exige MFA (`MfaRequired`). En la copia local se apagó para poder probar por API; **en TEST sigue encendido**: Luis entra con su MFA |

Lo que le falta a TEST para la demo: el esquema de los Lotes 256–258 (`db-update`), los clientes reales, 7 productos nuevos, todo lo de la sección 4 (lista de precios, kit OFERTA1, roles verificados, reglas, ajustes de envío y QuickBooks, exenciones de IVU), representantes y rutas, y el reporte de cuentas por cobrar.

---

## 2. Qué se cargó y cómo se comprobó

### 2.1 `db-update` sobre la copia
| Prueba | Resultado |
|---|---|
| `db-update --dry-run` | Imprime solo «simulación: no se cambió nada» (no lista cambios) |
| `db-update --dry-run --comparar-esquema` | 16 s; crea una base temporal `<base>_shadow_<fecha>`, la compara y la borra sola; lista los 84 cambios de esquema de arriba (nada se escribe en la base real) |
| `db-update` | 14 s, código de salida 0, sin advertencias; 282 → 291 tablas |
| `db-update` otra vez | 4 s, «Script logistica-db-update.sql ya aplicado (hash …); se omite» y «base de datos al día»: **idempotente** |
| Respaldo | El comando **no** hace respaldo: se hace antes, a mano (aquí: `BACKUP DATABASE … WITH INIT, COMPRESSION`, 0.15 s) |
| Permisos nuevos | 0 nuevos que propagar (los de los Lotes 257/258 ya los trae el SQL; el rol administrador y los roles de ventas los tienen) |

### 2.2 Maestros reales de Solutions (CSV de QuickBooks) con `import-legacy`
Datos leídos: 708 clientes, 70 ítems (49 de inventario), 47 proveedores. Configuración usada: compañía y almacén **existentes** (se buscan por nombre/código: «Ya existían»), sin saldo inicial (TEST ya tiene el suyo), categoría por omisión `PERSONAL CARE` para los productos nuevos, sin `--update`.

| Entidad | Leídos | Creados | Ya existían | Omitidos | Rechazados |
|---|---|---|---|---|---|
| Compañía / almacén / categoría | 1 | 0 | 1 | 0 | 0 |
| Proveedores | 47 | 6 | 0 | 41 (no son de mercancía) | 0 |
| Productos | 70 | 7 | 39 | 24 (no inventario o excluidos) | 0 |
| Clientes | 708 | 704 | 0 | 4 (2 de prueba, la propia compañía y un `TEST CUSTOMER`) | 0 |
| Consignatarios | 755 | 755 | 0 | 0 | 0 |
| Contactos (correo y teléfono) | 1,497 | 1,497 | 0 | 0 | 0 |

- Simulación (`--dry-run`) y carga real dieron **el mismo conteo**; la segunda corrida real dio todo «Ya existían» (**idempotente**).
- Comprobación contra los CSV: productos activos en Solutions 49 (48 + el kit OFERTA1); clientes 711 (7 `PRUEBA-*` + 704); proveedores 8 (2 `PRUEBA-*` + 6); posiciones de existencia sin cambio (38 filas); términos de pago de los clientes cargados: CHEQUE 376, Net 30 215 (208 + los 7 de prueba), Net 15 41, Net 45 21, ACH 21, CASH 19, Consignment 11, Net 20 3, sin término 4. Coinciden con la columna `Terms` del CSV.
- Rechazos legítimos de la simulación: **0**. Advertencias (33): 4 direcciones sin línea de ciudad (quedan con «SIN CIUDAD»), 1 SKU normalizado, el resto son ítems que no son de inventario (servicios, grupos, descuentos, impuestos) que no se cargan.
- `--dry-run --update` (no se aplicó): cambiaría 34 productos y 3 proveedores existentes. **No se recomienda `--update` en TEST** sin revisar su reporte: pisaría costos, precios y nombres que Luis ya cuidó.

**Preparación de datos necesaria (en una copia, nunca en el original):** 5 SKU de QuickBooks se llaman distinto en TEST y habrían creado **productos duplicados**:

| En QuickBooks | En TEST | Qué se hizo |
|---|---|---|
| `NECH 1001`…`NECH 1004` (con espacio) | `NECH-1001`…`NECH-1004` (con guion) | Se cambió el nombre en la copia del CSV de ítems (`prep-datos.py`) |
| `PD-23*36/15/10` | `PD-23-36/15/10` | Ídem |

Sin este paso el importador habría creado `NECH1001`… y `PD-23*36/15/10` además de los de TEST (el importador solo quita los espacios). Consecuencia en QuickBooks: el archivo IIF usa el SKU de Teikem como nombre del ítem, así que **en QuickBooks hay que renombrar esos 5 ítems al SKU de Teikem** (ya lo pedía el LEEME del Lote 228).

### 2.3 Configuración posterior (scripts `scripts/solutions-pedido-vendedores/`)
Se corrieron en el orden del LEEME, cada uno con `@Aplicar = 1` (copias en `sim/sql/`). Cambios respecto del original:

| Script | Resultado y notas |
|---|---|
| `01-marcas` | 6 productos corregidos. **Pisa marcas de Luis**: `DEPOT` → `CARTONES` (2 cajas), `ABELLE`/`YARDLEY` → `GLOBAL`, los dos underpads → `PADIMONT`. Es lo que quiere el formulario, pero conviene avisarle. Quedan 7 productos activos sin marca (5 `IVB00x`, `MPR-30255`, `PD-3155-90GS`: no estaban en el formulario) |
| `02-kit-oferta1` | Kit y oferta OFERTA1 creados; falta la foto (paso manual en pantalla) |
| `03-roles` / `04-usuarios` | 0 cambios (los roles ya existían); verificado que los usuarios de prueba tienen su rol. `04` se llenó con los correos de los usuarios `PRUEBA` de TEST. Hay un rol hecho a mano «Sales Supervisor» (con un usuario) que no es el de fábrica `SalesSupervisor` |
| `05-forma-de-pago` | Informe: 4 clientes sin término (la propia compañía, un cliente real de farmacia, un cliente 3PL y un `TEST CUSTOMER`); se dejan |
| `06` vs `12` | **Se corrió el `12`** (precios de QuickBooks), no el `06` (precios del formulario): el propio `12` dice que sustituye al `06` y los precios de QuickBooks son los que se comparan con las facturas. **Ojo:** los precios del `12` están escritos dentro del script (QuickBooks del 2026-11-10). Hoy coinciden con el CSV de ítems (0 diferencias), pero el script no incluye 3 productos nuevos (`PD-23-36-45gms3/50`, `PD-23*36/15/10`, `PD-3155-90GS`); se hizo una copia `12b` con esas 3 filas (la lista quedó con 41 renglones). Hay que agregar esos renglones al script antes de que Luis lo corra |
| `07-lista-negociada` | Borrador vacío de guantes y cajas (la completa el supervisor) |
| `08-ajustes-envio` | Envío $12.00, gratis desde $120.00; términos de QuickBooks (CHEQUE, CASH, ACH, Net 15/20/30/45, Consignment, PK BY REP). La cuenta y el ítem de IVU/envío siguen por omisión: confirmar los nombres exactos de QuickBooks |
| `09-reglas-de-aviso` | 3 reglas creadas (en el ensayo con `@CorreoQuickBooks = 0`). **En TEST el correo del día a la oficina va activado por omisión (`= 1`)**: sale a `teikem@cerevelo.com` por la desviación de TEST; decidir antes si se quiere |
| `10-quickbooks-ya-mandados` | 48 productos y 704 clientes marcados «ya en QuickBooks» (los 7 clientes `PRUEBA` y los kits quedan fuera) |
| `11-impuesto-productos` | 11 productos exentos (los «Non» de QuickBooks: `051885`, `070120`, `24-081028`, `24-083225`, `52800`, `53310`, `53350` y los 4 guantes); la lista del script **coincide con el CSV de hoy** |

### 2.4 IVU de Puerto Rico y las siglas de impuesto de QuickBooks
TEST ya trae la tasa `IVU` = Estatal 10.5 % (`STATE`) + Municipal 1 % (`CITY`) = 11.5 %, la misma que QuickBooks («PR SALES TAX» = 11.5 %). Lo que significa cada dato del CSV de clientes y cómo quedó (**supuestos a confirmar por Luis**):

| Dato de QuickBooks | Clientes | Qué es en QuickBooks | Cómo quedó en Teikem (ensayo) |
|---|---|---|---|
| Tax item = `PR SALES TAX` | 32 (4.5 %) | Grupo de impuesto 11.5 % (Sales Tax Estatal 10.5 % + Sales Tax Municipal 1 %) | Sin exención: paga 11.5 % |
| Tax item = `Sales Tax Estatal` | 124 (17.5 %) | Solo el estatal, 10.5 % (autoridad: Secretario de Hacienda) | Exención **parcial** (componente `CITY`): paga 10.5 % |
| Tax item = `Out of State` | 550 (77.7 %) | Ítem al 0 % «venta fuera del estado, exenta de impuesto» | Exención **total** (`ALL`): no paga IVU |
| Sales Tax Code = `Non` | 8 | El cliente no paga impuesto, sea cual sea su ítem | Exención total |
| Sales Tax Code = `Tax` | 700 | El cliente es gravable | — |
| Producto «Non» | 11 de 49 | El producto no lleva IVU | Categoría de impuesto `EXEMPT` (script 11) |

Dato clave: el 78 % de los clientes está como «Out of State» aunque son farmacias de Puerto Rico; casi seguro se usa como «exento por reventa» (el campo «Resale Num» vino vacío en todos). **PREGUNTA 3.** Mientras Luis no confirme, el ensayo los trató como exentos.

**Hallazgo (diseño, no error):** la API de exenciones (`POST /api/v1/tax/exemptions`) exige el documento que respalda la exención («La exención necesita el documento que la respalda.», 400; Lote 248). QuickBooks no trae certificados, así que **no se pueden cargar 672 exenciones por la API**: en el ensayo se insertaron por SQL (`ClientTaxExemption` con `ClientDocumentId` nulo, es decir, «Falta el documento», tipo «QuickBooks (revisar)») y valen igual para el cálculo. Se ven en Contabilidad → Impuestos → Exenciones con el chip «Falta el documento» y se vinculan después con su certificado. Resultado de ejemplo: 3 clientes con «Sales Tax Estatal» pagaron 10.5 % exacto en las facturas de la réplica.

### 2.5 Usuarios, representantes y rutas
- Usuarios de prueba: TEST ya tenía los `teikem+prueba-*` (admin, 2 ventas, supervisor, oficina, almacén, consulta…); se usaron esos en vez de crear `teikem+sim-*` (en la base nueva sí se crearon). Rol por usuario verificado.
- Representantes: «Pasar el campo Representante» creó **7** (`MRG`, `COD`, `SLV`, `RA`, `ASG`, `ISO`, `KDF`) y enlazó 701 de 704 clientes cargados (3 sin representante). Distribución: MRG 20.7 %, COD 19.3 %, SLV 18.7 %, RA 15.3 %, ASG 10.6 %, ISO 10.4 %, KDF 4.5 %.
- Para la demo: 2 rutas de ensayo («Ruta Norte» con MRG, «Ruta Sur» con SLV), cada una con un vendedor de prueba, «Pasar rutas desde representantes» → 278 clientes con ruta. **Los otros 5 representantes quedan sin usuario ni ruta** (el informe de morosidad por ruta los agrupa en «Sin ruta»): depende de la **PREGUNTA 1**.

---

## 3. Preguntas abiertas para Luis

| # | Pregunta | Por qué importa | Supuesto del ensayo |
|---|---|---|---|
| 1 | Las siglas de «Rep»: `MRG` (146 clientes), `COD` (136), `SLV` (132), `RA` (108), `ASG` (75), `ISO` (73), `KDF` (32). ¿Quién es cada una y a qué **ruta** va? ¿`COD` es un vendedor o «cobro contra entrega»? | Cada representante necesita un **usuario** y una ruta; sin eso no hay «ruta del vendedor» ni informe por ruta | Solo `MRG` y `SLV` con usuario de prueba y ruta de ensayo; el resto sin usuario |
| 2 | Los 7 vendedores del formulario (Planas, Ramos, Rodríguez, Vélez, Olivas, Ortiz, Santiago) ¿corresponden a estas siglas? ¿Con qué correos? | Crear sus usuarios (script 04 y pantalla) | No se asignó ninguno |
| 3 | «Out of State» (550 clientes), «Sales Tax Estatal» (124) y «PR SALES TAX» (32): ¿es lo que se supone (exento total / solo estatal / 11.5 %)? ¿Hay certificados de reventa? ¿Quién los sube? | Define cuánto IVU se cobra en cada factura | Como la tabla de 2.4 |
| 4 | **Cadenas y descuentos**: «Customer Type» vino vacío en los 708 clientes. ¿Cómo se agrupan los clientes en cadenas (p. ej. las farmacias con número `#N`) y qué descuento o precio especial lleva cada una? | En las facturas reales, el precio unitario de `52800` va de −32 % a −40 % contra la lista (ver 5.3): son precios negociados que no están en ninguna lista de Teikem | Todos pagan la lista general |
| 5 | **Límite de crédito** (`Credit Limit`) y **número de reventa** (`Resale Num`): vinieron vacíos en todos | Crédito y exención | Sin límite |
| 6 | **Consignación** (11 clientes, 11 facturas abiertas, todas «vencidas» porque QuickBooks las vence a los 90 días): ¿se les bloquea igual? ¿Cómo se cobra? | El bloqueo por vencido las cuenta como vencidas | Se bloquean como a cualquiera |
| 7 | Clientes de QuickBooks sin emparejar: solo **1** nombre en el reporte de cuentas por cobrar (la propia compañía, un pago pequeño). Además `TEST CUSTOMER(NOT USE)` y la propia compañía son «clientes» en el CSV. ¿Se excluyen? | Ensucian la lista de clientes | Excluidos en la configuración del ensayo |
| 8 | El número de factura: QuickBooks usa `2025-NNNN` (de `2025-1937` a `2025-6268` en el reporte) y Teikem `FAC-#####`. Para que las facturas de Teikem **concilien** con «Facturas abiertas» hay que poner la numeración de la factura en `2025-####` y el siguiente número en 6269 (Sistema → Ajustes → Numeración). ¿Se hace? | Sin esto ninguna factura de Teikem concilia: todas serían «sin pasar a QuickBooks» o externas duplicadas | No se cambió |
| 9 | ¿Quién autoriza ventas a clientes con vencido? Hoy solo el administrador (`orders.overdue_override`); el supervisor y la oficina **no** (en la cola del supervisor, `canAuthorize = false`) | Define el permiso y el tope por persona | Solo el administrador |
| 10 | ¿Los guantes `NECH` y los precios especiales por cliente (QuickBooks los factura a precios distintos de la lista, en un caso por encima) van en la lista negociada (script 07)? | El precio de Teikem sale más bajo en uno de los casos | Lista de guantes vacía |
| 11 | Existencias: TEST tiene unas 1.6 veces las unidades del CSV de QuickBooks de hoy, con otro reparto. ¿Cuál es la verdad para la demo? | Los inventarios no coincidirán con QuickBooks | Se dejó el de TEST |
| 12 | ¿El cargo de envío lleva IVU? (`@EnvioLlevaIvu`, pregunta para el contador) | Cambia el total de las entregas | Sin IVU (no se tocó) |

---

## 4. Cuentas por cobrar (Lotes 257 y 258) — resultados del reporte «Facturas abiertas»

Archivo: 420 facturas abiertas + 35 créditos (28 pagos sin aplicar, 6 notas de crédito, 1 asiento), 455 filas; sin filas conciliadas porque TEST no tiene facturas todavía. Fecha de corte sugerida: la del día. El TOTAL del reporte **cuadra** con la suma de las filas.

| Lista de la simulación | Cantidad |
|---|---|
| Conciliadas | 0 (esperado: TEST no tiene facturas) |
| Externas (clientes emparejados) | 420 (100 % de las facturas) |
| Nombres sin emparejar | 1 (un pago de la propia compañía; 0.1 % del saldo) |
| Créditos a favor | 35 |
| Por confirmar / conflictos / cambio grande | 0 / 0 / no |
| Advertencias | 0 |

**El emparejamiento funcionó por completo** gracias al campo «Código QuickBooks» que dejó la migración (nombre exacto del cliente en QuickBooks): no hizo falta enlazar ningún nombre a mano. Los 273 nombres con facturas existen como clientes de Teikem.

Lo vencido (sin gracia), al corte, como parte del saldo abierto: **40.9 %** del saldo está vencido; **163 de 273** clientes con facturas tienen algo vencido (60 %).

| Antigüedad (desde el vencimiento) | Facturas | % del saldo |
|---|---|---|
| Al día | 224 | 59.1 % |
| 1–30 días | 138 | 26.4 % |
| 31–60 | 31 | 6.7 % |
| 61–90 | 12 | 3.1 % |
| Más de 90 | 15 | 4.8 % |

| Término | Facturas | % de su saldo vencido |
|---|---|---|
| CHEQUE | 74 | 94 % |
| ACH | 14 | 90 % |
| CASH | 2 | 100 % |
| Consignment | 9 | 100 % |
| Net 15 | 23 | 59 % |
| Net 20 | 3 | 44 % |
| Net 30 | 220 | 26 % |
| Net 45 | 73 | 35 % |
| (sin término) | 2 | 100 % |

Con la regla de la compañía en «Bloquear» (gracia 5 días para términos con crédito, 30 para pago inmediato, mínimo $25, reporte de 7 días como máximo): de 289 clientes en el informe, **75 (26 %)** quedan en «Orden nueva: Bloquea/Avisa» y 214 «Sigue»; el vencido que cuenta baja a ~53 % del vencido sin gracia (por la gracia y los créditos). Por término: CHEQUE 8 de 88 bloquean (el resto está dentro de los 30 días de gracia), Net 30 43 de 135, Net 45 10 de 21, Net 15 7 de 20, ACH 2 de 11, Consignment 4 de 8, Net 20 1 de 1, CASH 0 de 4.

**Lo raro, anotado:**
- Los términos inmediatos (CHEQUE, ACH, CASH) salen 90–100 % «vencidos» en el informe porque vencen el día de emisión; **la gracia de 30 días evita el bloqueo** (comprobado: un cliente CHEQUE con 1 día vencido «Sigue»; otro con 69 días «Bloquea»). Pero el informe de morosidad muestra su vencido sin gracia: puede asustar. Conviene explicarlo en la demo.
- Consignación: vence a los 90 días; las 9 facturas ya pasaron.
- Un cliente con crédito igual al vencido queda en «Sigue» (los créditos lo compensan).
- El informe por **Ruta** muestra el 76 % del vencido en «Sin ruta» porque solo 2 representantes tienen ruta (pregunta 1).

Escenario de la demo probado (lote 257/258), con un cliente de término Net 30 y 47 días de vencido (`C-001`):

| Paso | Resultado |
|---|---|
| Modo «Solo avisar» y vendedor solicita una orden | Pasa (HTTP 200, `REQUESTED`); la orden trae la decisión `WARN` |
| Modo «Bloquear» y vendedor solicita | **422** «El cliente tiene {monto} vencido (la factura más vieja lleva 47 días).» (importe sin símbolo de moneda) |
| El vendedor intenta autorizar solo | **403** «Falta el permiso 'orders.overdue_override'.» |
| El vendedor pide autorización | `PENDING`, caduca en 48 h; el supervisor ve la cola **vacía** (no puede autorizar) |
| El administrador la aprueba | Orden `REQUESTED` con autorización `APPROVED` |
| Promesa de pago del administrador (máximo, hasta una fecha) | `ACTIVE`; el vendedor solicita sin autorización; baja el saldo de la promesa |
| Limpieza | Órdenes de prueba canceladas, promesa revocada, modo final «Solo avisar» |

---

## 5. Historial de ventas y réplica de facturas reales

### 5.1 Importar «Sales Items» (2026-12-01 a 2026-12-08)
357 líneas, 119 facturas, total que **cuadra** con el del reporte. Clasificación: 318 producto, 39 descuento (todas el descuento `DISCOUNT SO1` de la oferta 1 en 6), 0 envío, 0 otro cargo. Clientes emparejados: 117 de 117 (100 %). Ítems emparejados: 27 de 32 al primer intento; los 5 que no emparejaron son exactamente los de la preparación de 2.2 (`NECH 100x` → 49 líneas y `PD-23*36/15/10` → 3 líneas): se enlazaron a mano con `POST /api/v1/sales-analysis/unmatched/link` y la segunda simulación dio 0 sin emparejar. Importación real: `REPLACE_SAME_FILE` en la repetición (no duplica).

### 5.2 Las 5 facturas repetidas como órdenes de venta
Flujo por el API: crear borrador → solicitar → despachar (almacén) → corrida de facturación (revisar, aprobar con reauth) → exportar el IIF desde la pestaña QuickBooks de la oficina (sin «clientes y productos nuevos»). Resultado: 5 órdenes `SHIPPED`, 5 facturas emitidas, archivo `.iif` bien formado (encabezados `!TRNS/!SPL/!ENDTRNS`, tabuladores, fechas `MM/DD/AAAA`).

| Factura | Perfil | Líneas QB / Teikem | Cantidades | Subtotal Teikem vs QB | IVU Teikem |
|---|---|---|---|---|---|
| F-1 (`C-006`, Net 15) | 1 línea (`52800`) | 1 / 1 | Iguales | **+58.9 %** | 0 (producto exento) |
| F-2 (cliente CHEQUE) | 7 líneas, guantes, sin descuento | 7 / 7 | Iguales | **+20.6 %** | 10.5 % solo sobre lo gravable |
| F-3 (`C-005`, Net 15) | Oferta 1 en 6 (descuento `SO1`) | 5 + descuento / 4 | Iguales (el kit ×10 = 60 `52800` + 10 `070120`) | **+0.9 %** | 10.5 % |
| F-4 (cliente Net 30) | 3 líneas | 3 / 3 | Iguales | **+41.7 %** | 0 |
| F-5 (cliente CHEQUE) | 3 líneas con guantes | 3 / 3 | Iguales | **+2.1 %** | 10.5 % |

### 5.3 Diferencias (todas)
1. **Precio unitario: la diferencia principal.** QuickBooks factura `52800` a precios negociados por cliente (en las 3 facturas donde aparece: −37 %, −32 % y −40 % contra la lista; es decir, Teikem cobra +59 %, +47 % y +67 % más); `070120` −16 % (Teikem +19 %); `MPR-49002` −22 % (Teikem +28 %); `MPR-30503` −18 % (Teikem +21 %, en 2 facturas). En cambio `NECH 1004` salió +5 % sobre la lista en QuickBooks (Teikem −4.8 %). Teikem usó la **lista general** porque no existe ninguna lista por cliente ni por cadena (pregunta 4). **No es un error del código**: hay que cargar las listas por cliente/cadena (Lote 247) con los precios negociados.
2. **Oferta 1 (kit):** QuickBooks factura 60 `52800` a la lista, 10 `070120` a la lista y una línea de descuento `DISCOUNT SO1` por el monitor gratis. Teikem factura **una línea del kit OFERTA1 ×10 al precio de oferta** (mismo total de esas líneas) y, en el IIF, la **prorratea en dos líneas** (`52800` a 5.8715 y `070120` a 6.711 en lugar de 6.99 y 7.99 más el descuento). Mismo total; distinto desglose: QuickBooks ya no tendrá la línea de descuento. Confirmar con el contador.
3. **Nombres de ítem en el IIF:** salen `NECH-1004`/`PD-23-36/15/10` (SKU de Teikem) → renombrar en QuickBooks (2.2).
4. **IVU y total** (no comparables: el CSV de ventas no trae impuesto): cobró 10.5 % en las 3 facturas de clientes «Sales Tax Estatal» sobre lo gravable; los productos exentos no pagaron. La suma de los subtotales de las 5 facturas de Teikem es **+18.8 %** sobre la de QuickBooks, por lo dicho en el punto 1.
5. **Número de factura:** `FAC-00001`… frente a `2025-NNNN` (pregunta 8). Fecha: hoy, no la del 2026-12 de QuickBooks. Vencimiento: por el término del cliente (Net 15 → 15 días; CHEQUE → el mismo día).
6. Los productos con precio 0 en QuickBooks (`MPR-30255`) y los 7 productos nuevos sin marca (`IVB00x`, `MPR-30255`, `PD-3155-90GS`) no están en la lista de precios (aviso: no se pueden vender por pedido guiado hasta que se les ponga precio).

---

## 6. Hallazgos técnicos (bugs de código: ninguno confirmado)

No apareció ningún error de código. Lo que sí hay son **comportamientos a tener presentes** (con su reproducción):

| # | Hallazgo | Reproducción |
|---|---|---|
| H1 | `db-update --dry-run` no lista los cambios (solo «simulación: no se cambió nada»); la lista sale con `--dry-run --comparar-esquema`, que crea y borra una base `*_shadow_*` (necesita permiso de crear bases en el SQL Server) | Correr los dos |
| H2 | `import-legacy` y TEST: SKU distintos entre QuickBooks y Teikem crean **duplicados** en silencio | Cargar el CSV sin la preparación de 2.2: 5 productos de más |
| H3 | El reporte de `import-legacy` lleva solo fecha y hora hasta el minuto: una simulación y la carga real hechas en el mismo minuto **se pisan** el archivo del reporte | Correr `--dry-run` y real seguidas |
| H4 | Exenciones por API exigen documento (400); no hay forma de cargarlas masivamente desde QuickBooks sin SQL | `POST /api/v1/tax/exemptions` sin `clientDocumentPublicId` |
| H5 | El script `12-lista-precios-quickbooks.sql` lleva los precios escritos dentro y le faltan 3 productos nuevos | Correrlo sobre una base con los 7 productos nuevos |
| H6 | El script `01-marcas.sql` reescribe marcas que ya estaban puestas (ABELLE, YARDLEY, DEPOT) | Correrlo sobre TEST |
| H7 | `dispatch` con cuerpo vacío responde 400 «Indique qué líneas se despachan.» (hay que mandar `lines` con `lineId` y `quantity`) | `POST /sales-orders/{id}/dispatch {}` |
| H8 | En el informe de Morosidad por Ruta los grupos no traen `clients` ni `openBalance` en el JSON (solo `overdue`); la tabla por cliente sí | `GET /api/v1/sales-analysis/receivables?groupBy=ROUTE` |
| H9 | El supervisor de fábrica no puede autorizar vencido: `canAuthorize=false` en su cola | Ver pregunta 9 |

---

## 7. Guion de la demo en vivo (5 casos)

Los nombres reales de los clientes `C-00N` están en `sim/guion-con-nombres.md` (fuera del repositorio). Orden recomendado; se hace con el vendedor de prueba (Ventas 1) salvo donde se diga otro usuario. Antes de empezar: bloqueo en «Solo avisar»; reporte de cobros importado hoy (si es más viejo de 7 días nadie se bloquea).

| # | Caso | Con quién | Qué mostrar | Qué debe verse |
|---|---|---|---|---|
| 1 | Aviso de vencido | `C-001` (Net 30, 47 días de vencido) | Nuevo pedido → elegir cliente → 2 × `52800` → Solicitar | Chip «Vencido $… (la más vieja lleva 47 días)» y «Se avisa, pero la orden se puede solicitar»; la orden queda Solicitada |
| 2 | Bloqueo y autorización | `C-001` con la regla en «Bloquear» | Mismo pedido: Solicitar → «El cliente tiene … vencido…» → «Pedir autorización» (con nota) → como administrador: Contabilidad → Ventas → «Pendientes de autorización» → Autorizar | Mensaje 422, orden «Pendiente de autorización» sin reservar, y tras autorizar pasa a Solicitada con el historial «Vencido autorizado por…». Mostrar que el supervisor no ve el botón |
| 3 | Promesa de pago | `C-001` o `C-002` (Net 45, 93 días) | Ficha del cliente → «Cuentas por cobrar» → «Autorizar a vender» (hasta una fecha, con monto máximo) → el vendedor solicita | La orden pasa sin pedir autorización; el saldo de la promesa baja; se puede revocar |
| 4 | Gracia de los términos inmediatos | `C-003` (CHEQUE, 1 día vencido) y `C-004` (CHEQUE, 69 días) con «Bloquear» | Pedido a cada uno | `C-003` «Sigue» (gracia de 30 días); `C-004` bloquea. En el informe de Morosidad `C-003` aparece con vencido pero «Sigue» |
| 5 | Venta completa con IVU y QuickBooks | `C-005` (Net 15, «Sales Tax Estatal») | Kit OFERTA1 ×10 + 3 productos → despacho en almacén → corrida de facturación (revisar, aprobar con contraseña) → pestaña QuickBooks → exportar → abrir el `.iif` | IVU 10.5 % (no 11.5 %, por la exención municipal); el kit sale en el IIF como `52800` y `070120`; lo exento (Prodigy y guantes) sin IVU; la factura «por pasar» desaparece al confirmar «Sí, ya están» |

Cierre sugerido: el informe de Morosidad (por Cliente y por Ruta) y el panel de la ficha. Los pasos de pantalla (Playwright) no se corrieron en este ensayo: todo se hizo por el API; **falta mirar las pantallas** (regla de pantallas del dueño) antes de la demo.

---

## 8. Guía paso a paso para repetirlo en TEST

Quién y dónde: lo decide Luis (el servidor de TEST). **Todo en TEST (copia de producción), nunca en producción.** TEST desvía todo correo a direcciones que no son `@cerevelo.com` hacia `teikem@cerevelo.com` (`Email:RedirectTo`) y **no se usa Brevo**: ningún paso de esta guía manda correo (si el API de TEST tiene la llave de Brevo, las reglas de aviso y las invitaciones sí pueden mandarlo: para estos pasos usar el API de TEST como ya está, pero sin disparar invitaciones ni «Olvidé mi contraseña»). `<RUTA>` marca lo que cambia en su servidor. El API se corre con `ASPNETCORE_ENVIRONMENT=Production` y la cadena de conexión de TEST.

1. **Respaldo** de la base de TEST (completo, con compresión) y comprobar que se puede restaurar. Para TEST: `BACKUP DATABASE <BASE-TEST> TO DISK = '<RUTA>\TEST-previo-2026-12-09.bak' WITH INIT, COMPRESSION`.
2. **Copiar** la carpeta de publicación del API del 2026-12-09 (con el binario que tiene los Lotes 256–258) y detener el sitio.
3. **Simular** el update: `dotnet <RUTA>\Teikem.Api.dll db-update --dry-run --comparar-esquema` (≈ 20 s). Esperado: unos 84 cambios (9 tablas nuevas `Ar*`, `SalesField*`, `SalesOrderAuthRequest`, `ClientOverdueAuthorization`, `UserOverdueAuthLimit` y columnas en `Client`, `Invoice`, `Tenant`) y ninguna advertencia.
4. **Aplicar**: `dotnet <RUTA>\Teikem.Api.dll db-update` (≈ 15 s en la copia; código de salida 0). Repetirlo: debe decir «base de datos al día» (idempotente). Subir el sitio.
5. **Preparar los CSV** (copias; los originales no se tocan): `python3 -I <RUTA>/prep-datos.py "<RUTA-CSV-ORIGINAL>" "<RUTA-DATOS-PREP>"` (cambia en la copia de ítems `NECH 1001`…`1004` → `NECH-1001`…`1004` y `PD-23*36/15/10` → `PD-23-36/15/10`). En el CSV de clientes **no se cambia nada**.
6. **Config** a partir de `<RUTA>/config-test.plantilla.json` (ajustar las rutas de los 3 CSV de maestros y la carpeta de reportes; la compañía, el almacén `ALM-SOLUTIONS` y la categoría por omisión ya van). Clientes excluidos: `1`, `Alec`, `TEST CUSTOMER(NOT USE)` y la propia compañía.
7. **Simular la carga**: `dotnet <RUTA>\Teikem.Api.dll import-legacy <RUTA>\config-test.json --dry-run`. Esperado: Rechazos 0, Productos creados 7 / ya existían 39, Clientes creados 704, Proveedores creados 6, Consignatarios 755, Contactos 1,497, **Saldo inicial 0**. Si algo sale «Creado» en compañía o almacén: **parar** (el nombre no coincide).
8. **Cargar**: lo mismo sin `--dry-run` (≈ 75 s). Repetir: todo «Ya existían».
9. **Scripts de configuración**, en este orden y cada uno primero en simulación (`@Aplicar = 0`), luego en `1`: `sqlcmd -S <SERVIDOR> -d <BASE-TEST> -I -b -i <RUTA>\<script>.sql`. Orden y cambios a hacer: `01-marcas` → `02-kit-oferta1` → `03-roles` → `04-usuarios-vendedores` (correos de los usuarios reales de TEST) → `05-forma-de-pago-clientes` → **`12-lista-precios-quickbooks`** (no el 06; agregarle los 3 SKU nuevos antes de correr: `PD-23-36-45gms3/50`, `PD-23*36/15/10`, `PD-3155-90GS`) → `07-lista-negociada` → `08-ajustes-envio-quickbooks` → `09-reglas-de-aviso` (decidir `@CorreoQuickBooks`) → `10-quickbooks-ya-mandados` → `11-impuesto-productos`. Antes de cada uno, leer su salida de simulación.
10. **Exenciones de IVU** (decisión de la pregunta 3): generar el SQL con `python3 -I <RUTA>/exenciones-desde-qb.py` o el `exenciones-qb.sql` de la carpeta del ensayo, y correrlo con simulación previa; quedan «Falta el documento».
11. **Representantes y rutas**: en Análisis de ventas → Configuración: «Pasar el campo Representante…» (crea 7), poner usuario y ruta a cada uno (pregunta 1) y «Pasar rutas desde representantes» → Simular → Aplicar.
12. **Usuarios**: los de TEST ya existen; los que falten, uno por uno desde Sistema → Roles y usuarios (sin invitaciones masivas). Con MFA activo en TEST, cada uno entra con su MFA.
13. **Cuentas por cobrar** (usuario con `sales.receivables.import` y reauth): Análisis → Análisis de ventas → «Morosidad» → «Importar reporte de QuickBooks» → elegir `Solutions Open Invoices.CSV` → «Simular» → revisar (esperado: 420 externas, 0 sin emparejar o 1 si la propia compañía es cliente, 35 créditos, TOTAL «Cuadra con las filas») → «Confirmar». Por API: `POST /api/v1/receivables/import` (multipart `file`, `dryRun=true|false`).
14. **Bloqueo**: Sistema → Ajustes → Operación → Ventas → «Clientes con facturas vencidas»: primero «Solo avisar», para la demo «Bloquear la orden». Por API: `PUT /api/v1/tenant/settings {"overdueGuardMode":"WARN"|"BLOCK"}`.
15. **Historial de ventas**: Configuración → «Importar historial» → `Solutions Sales Items.CSV` → «Simular» (esperado: total cuadra, 0 clientes sin emparejar; 5 ítems sin emparejar si no se hizo la preparación del paso 5) → «Importar de verdad». Por API: `POST /api/v1/sales-analysis/import`.
16. **Verificar**: conteos (productos 48 + kit, clientes 711), informe de Morosidad por Cliente y por Ruta, un pedido de prueba con aviso y otro con bloqueo y los 5 casos de la sección 7.
17. **Si algo sale mal**: restaurar el respaldo del paso 1 (`RESTORE DATABASE … WITH REPLACE`) y repetir; nada de `db-reset` (prohibido fuera de desarrollo).

`repetir-en-test.sh` (en la carpeta del ensayo) imprime estos pasos con sus comandos y corre la parte automatizable; no contiene datos reales.

---

## 9. Lo que no se pudo hacer

- Mirar las pantallas con Playwright (recorrido y capturas de la regla de pantallas): todo se probó por el API.
- Probar la conciliación «Conciliadas» de cuentas por cobrar con facturas de Teikem (los números `FAC-` no coinciden con los `2025-` de QuickBooks; pregunta 8).
- Cargar los certificados de exención (no existen).
- Foto de la oferta OFERTA1 (paso manual en pantalla).
- Probar el IIF dentro de QuickBooks Desktop (solo se revisó su estructura).
- El aviso al correo de la oficina y de los avisos de autorización: sin correo por regla del proyecto.

---

## 10. Base final preparada (Teikem_Test_Simulacion)

Encargo de Luis: una base ya preparada para restaurar y correr la simulación, más los scripts para repetirlo. Se partió de una **restauración limpia** del respaldo original de TEST (sin las órdenes ni facturas del ensayo de las secciones 1 a 9). El respaldo (`WITH COPY_ONLY, COMPRESSION, INIT`, 17.5 MB comprimido en zip) y todo lo que contiene datos reales vive en `simulacion-local/` (fuera de Git); aquí solo el resumen.

### 10.1 Decisiones aplicadas
| # | Decisión | Qué se hizo |
|---|---|---|
| 1 | Numeración de la factura | Formato `2025-####`, siguiente 6269 (el máximo real `2025-NNNN` en el reporte de facturas abiertas y en el historial de ventas es 6268). Solo la compañía 2, por el API de numeración. Comprobado en una copia: la primera factura nueva salió `2025-6269` |
| 2 | Precio de lista = ítem | Lista general generada desde el campo `Price` de los ítems de inventario activos con precio > 0. Comprobación: 48 de 48 SKU de inventario del CSV coinciden con el precio del producto de Teikem; solo `101010` no existe (es de Depot); un producto con precio 0 no entra en la lista |
| 3 | IVU por los ítems de impuesto | Mapeo tomado de los ítems de impuesto del CSV: `Out of State` 0 % = exento total; `Sales Tax Estatal` 10.5 % = sin componente municipal; `PR SALES TAX` 11.5 % = estatal + municipal. 549 exenciones totales y 123 parciales (solo estatal), cada una con certificado de prueba |
| 4 | Representantes | Los 7 códigos de `Rep` tal cual, 701 clientes asignados. (Corregido después por Luis: rutas, personas y vendedores de ensayo **inventados**, ver 10.2) |
| 5 | Existencias | Ajuste de inventario por el API sobre el almacén de Solutions (motivo `OTHER` con nota) hasta igualar `Quantity On Hand`: 48 de 48 coinciden; no hubo negativas ni vacías con producto en Teikem; 1 SKU del CSV no existe en Teikem (`101010`). Ningún producto fuera del CSV se tocó |
| 6 | Marcas | El script `01-marcas` se corrigió para **solo llenar las vacías** (`01b`); las que Luis puso (ABELLE, YARDLEY, DEPOT) quedan |
| 7 | SKU duplicados | `prep-datos.py` (copias del CSV): 4 `NECH 100x` → `NECH-100x` y `PD-23*36/15/10` → `PD-23-36/15/10`; en QuickBooks hay que renombrar esos ítems |
| 8 | Cuentas por cobrar | Reporte de facturas abiertas importado y **confirmado** (420 externas, 35 créditos, 1 nombre sin emparejar) e historial de ventas importado (357 líneas); compañía en «Solo avisar» |
| 9 | Permisos de roles | No se tocaron; la autorización por vencido se dio por persona (ver 10.2) y la línea SQL para dársela a todo el rol queda comentada en el README |
| 11 | `db-update` | Con el binario actual, con respaldo previo; segunda corrida «al día» (idempotente) |

### 10.2 Corrección de Luis: lo que no está en los datos se INVENTA (y se marca)
Todo lo inventado está en `simulacion-local/DATOS-INVENTADOS.md` (fuera de Git). Resumen sin valores reales:
- **Rutas** Norte, Sur, Este, Oeste, Metro y Cadenas; cada código `Rep` a una ruta y a un usuario `teikem+sim-<código>` con rol Ventas; titular por ruta (el segundo representante de Norte queda de apoyo).
- **Cadenas** (revisadas por Luis): **la cadena principal** reúne a **todos los clientes cuyo nombre lleva la misma marca (51 sucursales; 13 con ventas en diciembre, 49 con facturas abiertas, 108 facturas)**. Sus precios de cadena en 2 productos vienen del historial (las 13 sucursales con ventas pagaron exactamente lo mismo: −40 % y −16 % contra la lista) y el resto lleva un 5 % inventado. Además se crearon 5 cadenas de nombre claro (≥ 5 sucursales con numeración «#N» o el mismo nombre de centro), con descuento inventado (4 % a 10 %). La pertenencia sale del nombre real del cliente; las notas de cada cadena son inventadas. Los precios de cadena no se aplican a los productos que alguna sucursal compró en el historial, salvo los dos reales de la cadena principal (gana siempre el precio más bajo). El prefijo de numeración por cadena **no** existe en la función de cadenas (no se hizo).
- **Límites de crédito** por término de pago o 3 veces lo vendido del historial; 3 sucursales de la cadena principal con ventas en diciembre con límite bajo (para probar el bloqueo por crédito). **SURI** inventado `SURI-######` para los clientes tributables.
- **Certificados de exención**: PDF de prueba con número `SIM-EX-#####` y vigencias inventadas (≈ 10 % por vencer en unas semanas).
- **Autorización por vencido**: permiso extra de esa persona (no del rol) al supervisor de ventas de ensayo con tope inventado; administrador sin tope; vendedor sin permiso. Compañía en «Solo avisar» y dos sucursales de la cadena principal (con vencido real y ventas en diciembre) con la excepción de cliente «Bloquear».
- **Precios especiales por cliente** (Lote 247) con el precio que QuickBooks facturó, para los clientes de las facturas de ensayo que no son de la cadena principal y los 15 de mayor venta; las sucursales de la cadena heredan el precio de la cadena.
- **Consignación:** sin carga; los clientes con término Consignment hacen que la orden nazca en consignación (comprobado).
- MFA apagado en la compañía solo para los usuarios de ensayo (se reactiva en Ajustes).

### 10.3 Verificaciones
- Conteos: 49 productos activos (48 + el kit OFERTA1), 711 clientes (704 + los 7 de prueba), 8 proveedores, 672 exenciones (100 % con documento), 701 clientes con representante y ruta, 81 clientes en cadenas, 24 listas (la general más precios especiales), 0 órdenes y 0 facturas.
- IVU en una factura de cada tipo (copia desechable, mismo pedido): exento total 0 %; estatal 10.5 % exacto; PR SALES TAX 11.5 %. El precio salió el de la lista del ítem.
- Réplica de las 5 facturas (dos de ellas sucursales de la cadena principal), con los precios de cliente y de cadena cargados (copia desechable): **los 5 subtotales coinciden al centavo** con QuickBooks.
- Cadena: una sucursal sin precio propio compra y el sistema cobra el precio de la cadena (origen «lista de cadena»); el análisis por cadena (mes 2026-12) muestra la cadena principal con 13 sucursales con ventas; la morosidad agrupada por cadena la muestra con 49 clientes con saldo.
- Crédito: pedido sobre el límite → 422. Vencido: bloqueo por cliente → 422; el supervisor autoriza; el vendedor 403.
- Respaldo restaurado con otro nombre; el API arrancó sobre esa copia y los usuarios entraron.

### 10.4 Límites
No se probó QuickBooks (solo la estructura del IIF) ni las pantallas (todo por API); el `.ps1` no se probó en Windows; el reporte de cuentas por cobrar vale 7 días (después nadie se bloquea hasta importar uno nuevo).

### 10.5 Cambios por revisión de Luis
- **Cadena principal** en vez de las 5 inventadas (ver 10.2). Datos reales usados para decidirla: 51 clientes con la misma marca en el nombre, 13 facturas de diciembre en el historial y 108 facturas abiertas.
- **Fotos de productos:** 30 de los 41 productos de Solutions ya tenían foto en TEST. Se comparó la base preparada contra la original restaurada: 30 = 30 productos con foto, huella de claves idéntica y los 30 archivos de producto sin cambios (la preparación nunca escribe ni borra esas filas). Las fotos son **archivos del almacén de archivos del servidor** (`Files:Root`), no están en el respaldo: restaurando en el mismo servidor de TEST siguen apareciendo; en otro no. Los 7 productos nuevos no tienen foto. Los 672 certificados de exención de prueba agregaron 672 filas de archivo (en el servidor donde se prepararon).
- **Lo inventado sobre clientes reales con ventas de diciembre y facturas abiertas:** los bloqueos por cliente, los límites bajos, las 5 facturas de réplica (dos sucursales de la cadena principal) y los precios especiales recaen en clientes con ventas del 1 al 8 de diciembre; rutas y vendedores van por el código `Rep` real de cada cliente.
- **Historial reciente:** lo único «reciente» que hay son las ventas del 1 al 8 de diciembre y el reporte de facturas abiertas; se usan tal cual. Faltan para demos de análisis más ricas: ventas de meses anteriores (el análisis por mes anterior sale en cero) y cuotas por ruta/representante (no existen; se pueden capturar a mano).
- **Resultado de la verificación (copia desechable):** IVU 0 % / 10.5 % / 11.5 % según el tipo de impuesto; numeración desde 2025-6269; los 5 subtotales exactos; bloqueo por vencido y por crédito, autorización del supervisor y promesa de pago funcionando; la base restaurada en otro nombre arranca con el API.

### 10.6 Procesos de la simulación (los del libreto de Solutions) y lo agregado por Luis
Los procesos de la simulación son los mismos del libreto de Solutions (Libretos 2 a 7), con datos reales y sin el 1 (la existencia ya está igualada). Ensayados por el API en copias desechables restauradas del respaldo («ANTES»: sin compras, recibos, órdenes ni facturas); la base entregada queda en ese estado.
- **Compras (Libreto 2):** archivo de compras en el formato de QuickBooks **inventado** (2 órdenes a proveedores reales con SKU y costos reales de los ítems; cantidades y fechas inventadas). «Revisar»: 2 listas, 0 bloqueadas; «Importar»: 2 órdenes «Enviada»; repetir: 2 ya importadas (no duplica). Un SKU escrito como lo escribe QuickBooks (con espacio) se reconoce.
- **Recibo (Libreto 3):** el almacén de Solutions recibe «Directo a posición» (su zona de recepción no tiene posiciones; no hizo falta crear ninguna). Confirmado cada recibo contra su orden, el inventario sube en las cantidades de la orden; volver a confirmar da 422; el operador de almacén no puede recibir contra orden de compra (403).
- **Venta, despacho, facturación e IIF (Libretos 4 a 6):** 5 facturas reales repetidas (2 de la cadena principal); los 5 subtotales coinciden con QuickBooks al centavo; IVU 0 / 10.5 % / 11.5 % según el tipo; facturas desde 2025-6269; IIF generado con cada transacción en 0.00 (comprobado con un programa); «Sí, ya están» las deja como pasadas.
- **Análisis (Libreto 7):** por representante, ruta, cadena, movimiento de productos y gráficos sin avisos de doble conteo, gracias a la fecha de corte del análisis (8/12/2026) que se dejó puesta. Sin ventas de noviembre, el comparativo con el mes anterior sale en cero.
- **Ajustes de QuickBooks aplicados** (de los campos de cuenta, costo, inventario e impuesto de los ítems): **IVU por componente (Lote 259)**: el IIF trae una línea de impuesto por componente, el estatal con el ítem «Sales Tax Estatal» y el municipal con el ítem «Sales Tax Municipal» (un grupo de impuestos no sirve como ítem de una línea del IIF; los dos ítems deben existir con esos nombres exactos en la compañía de prueba de QuickBooks); el ítem estatal queda además como respaldo para un IVU sin desglose. Ensayado en una copia: cliente exento, ninguna línea de impuesto; cliente que paga solo el estatal, una; cliente que paga todo, dos (12.54 = 11.45 + 1.09); cada transacción suma 0.00 y el impuesto de cada factura es el de Teikem, ítem de envío = el servicio de envío de QuickBooks, cuentas y términos de Solutions. **No se probó el IIF dentro de QuickBooks**: la guía para hacerlo (compañía de prueba, renombrar 6 ítems, importar, reportes, revertir, errores típicos y volver a Teikem) está en la carpeta local. Las órdenes de compra importadas de QuickBooks no se vuelven a exportar; solo las creadas en Teikem.
- **Documento de exención de IVU (Libreto 13):** los umbrales de aviso quedaron en 30, 15, 5 y **0** días (con solo 30, 15 y 5 un certificado ya vencido no genera aviso) y se encendieron dos reglas de aviso (por vencer y vencido) solo por campana, para el administrador, el supervisor y los vendedores de la ruta del cliente; «Avisar al cliente» apagado. Tres clientes reales con ventas: uno con el certificado ya vencido y su aviso ya emitido, otro con el certificado por vencer en 10 días sin escanear (se enseña corriendo el trabajo «Ejecutar ahora», que tarda unos 30 a 40 segundos), y otro vencido al que se le sube el certificado nuevo en vivo. Comprobado: con el certificado vencido el pedido cobra 11.5 % de IVU y, tras renovarlo, 0 %; el trabajo de aviso corrido de nuevo avisó solo el caso nuevo y no repitió los 35 ya avisados. Efecto de correr el trabajo una vez para preparar el caso 1: 34 certificados más por vencer (los que vencen en los siguientes 30 días) ya tienen su aviso.
- **Contraseñas:** la base entregada conserva las contraseñas originales de los usuarios de TEST (las de prueba solo existieron en copias desechables).

- **Lote 259 aplicado a la base entregada:** se recompiló el API, se aplicó `db-update` con respaldo previo (agrega `Tenant.QuickBooksTaxItemsJson`; la segunda corrida dice «al día») y se configuró el mapa de componentes por el API de Ajustes de QuickBooks. **Riesgo pendiente real:** nadie ha importado todavía, en un QuickBooks Desktop real, una factura con dos líneas de impuesto de ese tipo; si QuickBooks las rechaza o las recalcula, hay que ajustar el escritor del IIF.

### 10.7 Entrega final: paquete con el db-update y los scripts SQL de la simulación (reemplaza la entrega del respaldo `.bak`)
Luis no pudo restaurar el `.bak`, y no se entregan scripts de PowerShell ni de Python ni llamadas al API como parte de lo que él corre. Lo que se entrega es **un zip** (`Teikem_Simulacion.zip`, fuera de Git) con: (1) el script de actualización de la base de master (`Diseño/logistica-db-update.sql`, copia fiel del actual) y el instalador de TEST ya armado (que corre el db-update con simulación y respaldo); (2) **seis archivos T-SQL** que dejan la base de TEST con los datos de la simulación de Advance Solutions; (3) los archivos que usa la simulación (compras, IIF de QuickBooks, certificados PDF de ejemplo); (4) el libreto, el guion y la guía de QuickBooks.
**Cómo se generaron los `.sql`:** comparando la base ya preparada contra la base ORIGINAL de TEST con el db-update aplicado; la diferencia es lo que ponen los scripts. Sin ids fijos: todo por claves naturales (código de cliente, SKU, correo, nombre de ruta, cadena o rol, GUID de listas), con tablas temporales de carga y `INSERT … WHERE NOT EXISTS`; los catálogos, estatus, roles y permisos se buscan por su código o nombre.
**Garantías de cada archivo:** encabezado que se detiene si no se confirma que la base es de TEST (`@ConfirmoQueEsTest`), si la base parece de producción, si no existe la compañía o si el esquema no está al día (tablas de los Lotes 256 a 259); una transacción con `XACT_ABORT` y `TRY/CATCH` con `THROW` que revierte todo el archivo; progreso por `PRINT`; resumen de conteos al final; idempotente.
**Qué hay en cada archivo:** 1 ajustes de la compañía (QuickBooks con IVU por componente, «Solo avisar», umbrales 30/15/5/0, MFA apagado), usuarios de ensayo con su hash de contraseña, permiso de vencido por persona, numeración `2025-####` desde 6269, reglas de aviso; 2 proveedores, productos nuevos (sin foto), la oferta y la lista de precios general; 3 clientes con direcciones, contactos y campos personalizados, representantes, rutas, cadenas y listas de precios especiales; 4 existencias con asientos del ledger y saldo; 5 exenciones de IVU (sin archivo de certificado: «Falta el documento»), los 3 casos del documento de exención con vigencias relativas a hoy, cuentas por cobrar e historial de ventas; 6 (opcional) borra los avisos de los 3 certificados de ejemplo para generarlos en vivo.
**Fotos de productos:** los scripts no insertan, actualizan ni borran ninguna fila de archivo de producto ni cambian la columna de foto de ningún producto. De los productos que ya existen solo tocan el precio de lista y rellenan lo que está vacío (marca, categoría de impuesto de los ítems exentos y la marca «ya en QuickBooks»; esto último no estaba en la regla original de solo precio y marca y se hizo para que el IVU de los productos exentos salga bien: nunca pisa un valor puesto); los nuevos nacen sin foto.
**Verificación (base limpia restaurada del respaldo original + db-update + los 5 archivos):**
- **Comparación contra la base preparada:** 21 comparaciones por clave natural, todas iguales (productos y precios, marcas, existencias por SKU y por posición, clientes con límite, SURI y bloqueo, representante, ruta y cadena, direcciones, contactos, campos personalizados, exenciones, listas y renglones de precios, cuentas por cobrar, historial de ventas, ajustes de la compañía, numeración, usuarios y permisos, reglas de aviso, kit OFERTA1, rutas y personas).
- **Idempotencia:** la segunda corrida inserta 0 filas nuevas.
- **Fotos:** se agregó una foto nueva a un producto existente antes de correr los scripts; la huella de las filas de archivo de productos (conteo y hash de claves) y de las columnas de foto de `Product` es idéntica antes y después, también tras la segunda corrida.
- **Sistema:** la conciliación de inventario del sistema da cero diferencias (38 saldos); el API arrancó sobre la base resultante (sin correo): inicio de sesión del administrador y de un vendedor de ensayo con el hash copiado, venta de punta a punta (cliente con precio propio, precio de cadena, kit), IVU 0 / 10.5 % / 11.5 % según el tipo de cliente, primera factura `2025-6269`, informe de morosidad y análisis por cadena, y el IIF con el IVU por componente (cada transacción suma 0.00).
- **Aviso en vivo:** «Ejecutar ahora» del trabajo de vencimientos dio «2 aviso(s) nuevo(s): 1 por vencer y 1 vencido(s)» y los avisos llegaron a la campana del administrador, del supervisor y del vendedor de la ruta; el tercer caso (vencido hace 12 días) no avisa. Si el trabajo programado corre solo antes, el archivo opcional 6 los reinicia (probado).
**Límites:** no se probó en el servidor de TEST de Luis ni con SSMS (se corrió con sqlcmd); las fotos y los PDF de certificados son archivos del servidor y no viajan; correr `04` otra vez después de vender devolvería las existencias a las de QuickBooks; el `.bak` y los scripts de PowerShell/Python ya no se entregan.

### 10.8 Actualización del 2026-12-09: lotes con vencimiento y despacho por orden (Lotes 262 a 265)
Se agregaron al paquete dos archivos T-SQL (`07-lotes-y-vencimientos.sql` y `08-zonas-metro-isla-y-despacho.sql`, fuera de Git, con el mismo encabezado y las mismas salvaguardas que los otros: `@ConfirmoQueEsTest`, rechazo de base de producción, una transacción con `XACT_ABORT` y `TRY/CATCH` con `THROW`, idempotentes y con resumen), el `logistica-db-update.sql` de master con los Lotes 262 a 265 y los Libretos 22, 23 y 24 del libreto de pruebas (`docs/pruebas/libreto-solutions-proceso-y-nuevo.md`, Partes 9 y 10). Se corren **después** de los cinco archivos de la sección 10.7 y **antes** de la simulación en vivo.
- **07 (Lote 262):** 16 productos pasan a control por lote (no el que está en el kit de oferta ni en las facturas del ensayo); cada uno recibe tres lotes `SIM-<SKU>-A/B/C` con vencimientos relativos a hoy (~25 días, ~9 meses y ~18 meses; el C sin existencia, para recibir); la existencia sin lote pasa a los lotes A (30 %) y B (70 %) con ajustes del ledger; la fecha de primera entrada se escalona y un producto queda con la excepción FIFO (su lote que vence primero entró después). **Se detiene** (sin cambiar nada) si algún producto tiene recibos, avisos de llegada, órdenes de compra o de venta, avisos de salida, tareas o reservas abiertas; calcula la conciliación Kárdex ↔ saldo y se revierte si no da cero.
- **08 (Lotes 263 a 265):** niveles `METRO` (sin corte) e `ISLA` (corte 11:00), 8 zonas con 90 criterios (78 pueblos, 8 códigos postales y 4 rangos postales; **inventados**, reutilizando los pueblos y códigos de las direcciones de los clientes: 239 clientes en Metro, 460 en Isla y 5 sin zona), un cliente con zona forzada y otro sin zona a propósito, el modo de despacho `ORDER`, la regla «Orden de venta solicitada» encendida (correo al vendedor y copia al cliente: **solo configuración**, la base de ensayo no manda correo), la regla del almacén por campana activa y la del correo al grupo apagada, y la zona de las órdenes abiertas que no la tenían (igual que «Asignar zona»: sin tocar su día). Para volver al modo por lotes: Ajustes → Operación → «Modo de despacho» o `UPDATE dbo.Tenant SET SalesDispatchMode = 'BATCH' …`.
- **Verificación** (copia desechable de la base de TEST restaurada del respaldo, `db-update` de master, archivos 01 a 08 en orden; API de pruebas sin correo, puerto propio): 16 productos por lote, 48 lotes, 20,083 unidades en lotes, **0** unidades sin lote en esos productos, existencia total sin cambio, **conciliación 0** (tras el 07, tras un recibo y tras un despacho); el 07 se detiene con el mensaje exacto si hay una reserva abierta (y nada cambia), y una segunda corrida de 07 y 08 inserta 0 filas. Por el API: recibir contra una orden de compra pide lote y vencimiento (400 con el mensaje exacto sin lote, con lote nuevo sin fecha y en la parte de un reparto), reparte 1,000 en 600 + 400 en dos lotes y dos posiciones sin diferencia (orden de compra «Recibida»), FEFO reserva el lote que vence primero y el producto con excepción FIFO reserva el otro; el tablero `GET /sales-dispatch/board` trae órdenes en «hoy» y «después» (Isla después de las 11:00 sale al siguiente día hábil; con el corte en 23:59 sale hoy) y `POST /sales-dispatch/documents` numera `DSP-#####` una sola vez por orden (la reimpresión conserva el número). El API resuelve la zona de las órdenes igual que el SQL del 08.
- **Sin probar:** la pistola (`app-almacen`, Libreto 24) con un aparato; las pantallas con Playwright; QZ Tray; el correo (por regla del proyecto); un servidor de TEST real; el instalador de TEST con los Lotes 260 a 265 (el del paquete es anterior: hay que publicar uno nuevo desde master).
