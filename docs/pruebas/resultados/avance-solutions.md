# Avance — ejecución del libreto de Solutions por el API (2026-12-01)

API de pruebas `http://localhost:5080` (sin correo), base local `Teikem`, compañía Advance Solutions. Los pasos se ejecutan por el API con el usuario que indica cada paso. Leyenda: ✔ comprobado con la respuesta del API o la base · ✘ no coincide · P = solo se puede ver en pantalla (se ejecutó la acción de fondo si la había) · NE = no ejecutado.

## Preparación
- Fotos de productos: 34 de 34 filas del CSV subidas (ningún SKU sin encontrar). Quedan sin foto 7 productos que no están en el CSV: 00607-3, 00802-2, 00804-6, 121212, 53310, 53350, 979.
- P.1 ✔ (9 usuarios y roles) · P.2 ✔ (nadie tiene lo que «NO debe tener»; hay permisos de más que da el rol, ver informe) · P.3 ✔ por API (403 al escribir) · P.4 ✘ **no hay ninguna tasa de IVU ni tasa por omisión** (`GET /tax/rates` = `[]`) · P.5 ✔ ON_DISPATCH · P.6 ✔ sin reglas.
- Almacén ALM-SOLUTIONS: modo «Con acomodo» pero la zona de recepción (STG) no tiene posiciones; todo el inventario está en la posición PISO.
- Contadores antes: SKUs activos 41 · Unidades 69,900 · Bajo mínimo 3.

## Libreto 1 — Productos e inventario: terminado
✔ 1.1–1.3, 1.5–1.8, 1.10–1.20, 1.22, 1.23 · P: 1.4 (no hay ninguna fila con reservado), 1.9, 1.21 (sumas 18.00/6.00 las calcula la pantalla), 1.24.
Creados: PRUEBA-A, PRUEBA-B, PRUEBA-C, PRUEBA-NUEVO (con foto), oferta PRUEBA-OFERTA KIT, kit PRUEBA-KIT1. Después: SKUs 45, bajo mínimo 7, unidades 69,900.

## Libreto 2 — Compras: terminado
✔ 2.1, 2.7–2.9, 2.11–2.16 · P: 2.2–2.6, 2.10 (el archivo «lo que falta» lo arma la pantalla; el API devuelve missingProducts con PRUEBA-NOEXISTE), 2.17.
Q1 = PO-00001 (PRUEBA-OC-001, 350.00) · Q2 = PO-00002 (PRUEBA-OC-002, 220.00).

## Libreto 3 — Recibo: terminado (con variante)
- Condición de la base: almacén «Con acomodo» sin posición de recepción → crear recibo con acomodo da 422 «El almacén no tiene una posición de recepción (zona STAGING); indíquela.» Se usó «Directo a posición» elegido en el recibo.
- ✘ 3.7: «Usar posiciones sugeridas» asignó 0 y dejó 2 sin sugerencia (productos nuevos sin existencia ni posición preferida). Se puso la posición PISO a mano.
- ✘ 3.14 (texto): el API responde 422 «El recibo REC-00001 ya fue confirmado; no se puede modificar.», no «El recibo ya está confirmado.»
- ✔ 3.6, 3.8–3.13, 3.15, 3.16. R1 = REC-00001, R2 = REC-00002, ambos «Acomodado». PO-00001 y PO-00002 «Recibida». Unidades 70,290 (+390). Bajo mínimo 3.

## Variante de preparación (antes del libreto 4)
- Sin tasa de IVU el borrador de venta da 400 «Escoja la tasa por omisión en Impuestos → Reglas.». Se creó por el API (Administrador) la tasa `IVU` (Estatal 10.5 % código STATE + Municipal 1 % código CITY, desde 2026-01-01) y se puso por omisión.

## Libreto 4 — Venta con el asistente: terminado
✔ 4.1, 4.3–4.5, 4.7 (se pueden armar 50), 4.10 (faltante 300), 4.12–4.22 · P: 4.2, 4.6, 4.8, 4.9, 4.11, 4.23.
V1 = OV-00001 (PRUEBA-FARM 1, Ventas 1): subtotal 42.00, IVU 4.83, total 46.83, «Solicitada». Reservas A 2, B 1, C 10.

## Libreto 5 — Recolección y despacho: terminado
✔ 5.2, 5.3, 5.6 (409 exacto), 5.7–5.13 · P: 5.1, 5.4, 5.5, 5.14. E1 = EMP-00001. V1 «Despachada». Unidades 70,277 (−13).

## Libreto 6 — Facturación y QuickBooks: terminado
✔ 6.1, 6.2, 6.5–6.14, 6.16–6.22 · NE: 6.15 (QuickBooks Desktop, externo) · P: 6.3, 6.4, 6.23.
Corrida #1, F1 = FAC-00001 (46.83, «Emitida»). El `.iif` coincide renglón por renglón con 6.14. Se marcó F1 como pasada (6.18) aunque no hubo importación real en QuickBooks, para poder probar 6.18–6.20.

## Libreto 7 — Análisis de ventas: terminado
✔ 7.1–7.9, 7.11, 7.13–7.16, 7.18 · NE: 7.17 (no autorizado) · P: 7.10 (gráficos), 7.12 (descartar es de pantalla), 7.19.
Conciliación: diferencia 0.00; 42.00 en «Sin representante». Simulación: 7 líneas, 281.00 cuadra, 2026-09 140.00, 2026-10 141.00.

## Libreto 8 — Correo con la orden: terminado (con limitación del ambiente)
- Condición del ambiente: el API de pruebas no tiene correo; guardar una regla con el canal Correo encendido da 400 «El canal EMAIL todavía no está configurado en Teikem.» (8.5, 8.7 y 8.16 literales no se pueden). La regla «PRUEBA-correo orden» quedó creada con los textos del correo y el canal apagado.
- ✔ 8.6 (400 exacto), 8.8 (V2 = OV-00002, sin registro), 8.9–8.14 (vista previa: personal, cliente, inglés, 404, 403), 8.15, 8.22, 8.23.
- Variante 8.16–8.21 con el canal «Aplicación»: V3 = OV-00003, V4 = OV-00004. El Registro muestra «(Vendedor de la orden)» **Omitido**: «La orden no tiene un vendedor con usuario activo en la compañía.» (las órdenes aún no tienen vendedor: las rutas se crean en el libreto 9). El destinatario «Cliente de la orden» no genera fila por el canal Aplicación.
- NE: 8.19 (buzón del dueño), 8.18/8.21 por correo. P: 8.1–8.4, 8.24.

## Libreto 9 — Rutas de venta: terminado
✔ 9.1–9.3, 9.5–9.15, 9.17 (400 por API), 9.18–9.31 · ✘ 9.4 con Supervisor: `GET /analytics/attention` le da 403 (no tiene el permiso del panel «Necesita tu atención»); con Administrador sí salen las dos filas «ruta sin titular» · NE: «Aplicar» de 9.21 (el libreto dice no pulsarlo) · P: 9.16, 9.32.
Rutas PRUEBA-RUTA NORTE (titular Ventas 1, apoyo Ventas 2; clientes FARM 1 y FARM 2) y PRUEBA-RUTA SUR (titular Supervisor por el representante PRUEBA-REP SUR). V5 = OV-00005 (formulario, Ventas 1; vendedor Ventas 2, ruta NORTE; no cambió al cambiar el preferido). Cuota 1,000 a la ruta NORTE en 2026-12; «La cuota se mide por» quedó de vuelta en Persona.

## Libreto 10 — Cadenas: terminado
✔ 10.1, 10.3–10.23 (todos los conteos y mensajes coinciden) · P: 10.2 (mensaje de pantalla; el API dice «Escriba el nombre de la cadena.» 400), 10.5, 10.24.
PRUEBA-CADENA A = FARM 1, FARM 2, FARM 3 · PRUEBA-CADENA OTRA = OTRA 1 · PRUEBA-CADENA VACIA (reactivada, sin clientes). Por cadena: A 42.00, diferencia 0.00.

## Libreto 11 — Compras con plantilla y QuickBooks de compras: terminado
✔ 11.3–11.19, 11.21–11.29 (todos los mensajes y códigos coinciden; el `.iif` PURCHORD coincide con 11.19, sin bloques de nuevos) · NE: 11.20 (QuickBooks Desktop) · P: 11.1, 11.2, 11.30.
Plantilla «PRUEBA-Plantilla compras». T1 = PO-00003 (70.00, «En QuickBooks») · T2 = PO-00004 (8.00, «Por pasar» tras «No pasó»). Ambas «Enviada», sin recibir.

## Libreto 12 — Precios especiales y ofertas: terminado
✔ 12.1–12.5, 12.6b, 12.7–12.19, 12.21–12.23 · ✘ 12.6c: agregar otra vez `PRUEBA-A` a la cadena con las mismas fechas NO da 409: responde 200 y **cambia el precio** (8.00 → 9.00); se devolvió a 8.00 · ✘ 12.6a (texto): con «Desde» hoy y «Hasta» ayer el servidor dice «La fecha «hasta» no puede ser anterior a la fecha «desde».»; el mensaje del libreto solo sale si las dos fechas ya pasaron · 12.20: por API, al quitar al último excluido la oferta queda en modo «Excluir» sin nadie (el cambio a «para todos» lo hace la pantalla) · P: 12.24.
Lista PRUEBA-LISTA GENERAL (A 10.00, B 14.00, vigente). Cadena A: A 8.00, B 13.00. FARM 1: A 7.50. FARM 2: A 7.00 hasta 2026-12-11 («Vence en 10 d»). Ofertas PRUEBA-OFERTA INCL y EXCL desactivadas. PRUEBA-CADENA VACIA desactivada. V6 = OV-00006 (borrador del Supervisor, FARM 1: A 7.50 «Precio especial», B 14.00 lista general con aviso).

## Libreto 13 — Documentos con vigencia y exención de IVU: terminado
✔ 13.1 (marcas comprobadas en la base), 13.2–13.11, 13.13–13.15b, 13.16–13.22, 13.24–13.35 · ✘ 13.12 (texto): con «Vale desde» hoy y «Vale hasta» ayer el servidor dice «La fecha «hasta» no puede ser anterior a la fecha «desde».» (400); el mensaje del libreto («…la exención nacería vencida.») sale solo si las dos fechas ya pasaron · P: 13.23 (valores comprobados: 30, 15, 5; avisar al cliente apagado), 13.36.
Queda: FARM 1 con exención **estatal** vigente (PRUEBA-E-001, hasta 2026-12-26, «Renovado» por PRUEBA-E-002 hasta 2028-01-05 sin exención) → paga solo 1 % municipal. FARM 2 con exención **total** (PRUEBA-T-001, hasta 2027-03-01) → IVU 0. Producto PRUEBA-TEMPORADA; período PRUEBA-TEMPORADA dado de baja. Borrador OV-00007 (Ventas 1, PRUEBA-SIN CADENA 1, 13.21, sin enviar). Reglas «PRUEBA-documento por vencer» y «PRUEBA-precio por vencer» apagadas. Trabajo: 1.ª corrida «2 aviso(s) nuevo(s)…», 2.ª «0 … 2 ya se habían avisado». Registro: Campanita «Enviado» a Ventas 1 y Ventas 2.

## Libreto 14 — Modificaciones de órdenes de venta: terminado (14C sin probar: sin entrega configurada)
- 14A ✔ 14.1, 14.3–14.18 (todos los mensajes y códigos). M1 = OV-00008 (SIN CADENA 1): quedó C 13, B 1, A 1, total 70.25, «Solicitada», con modificaciones n.º 1 y 2 aplicadas (la 2 con evidencia), 3 y 4 retiradas. Borrador OV-00010 (Ventas 1, precio manual 4.00 de PRUEBA-A, 14.14, sin enviar). P: 14.2.
- 14B ✘ del libreto: con «Recogido» las recolecciones NO se pueden deshacer («Es un recogido: lo recolectado ya se lo llevó el cliente.», mínimo 4). M2 = OV-00011 quedó «Despachada parcial» (EMP-00002 y EMP-00003, 2 reservadas). Variante: se creó el consignatario PRUEBA-CONSIGNATARIO 1 y M2b = OV-00012 con «Entrega»: ✔ 14.19–14.24 (reversa mínima: se deshizo solo EMP-00005; kárdex «Ajuste» +2 «Reversa de recolección»; quedó Pedido 3 = Recolectado 2 (EMP-00004) + Reservado 1).
- 14C NE (14.25–14.28): empacar da 422 «No hay tarifa vigente para STANDARD/BOX; configure la tarifa en el contrato del cliente antes de confirmar.» → «no probado: sin entrega». M3 = OV-00013 quedó «Despachada» (EMP-00006, sin empacar). ✔ 14.29 (403 y 422) y el 400 de «Indique el motivo para reabrir el empaque.»
- 14D ✔ 14.30, 14.31, 14.34, 14.35 · ✘ 14.32: el mensaje de «adiciones abiertas» no sale: Oficina recibe 403 (no puede cancelar) y Administrador 422 «Solo se puede cancelar una orden en borrador o solicitada que no se haya despachado.» · 14.33 parcial (despacho con «Retiro»; unir al envío NE: sin entrega). M4 = OV-00014 (EMP-00007), A4 = OV-00015 (EMP-00008), adición de V1 = OV-00016 (EMP-00009), corrida #2, F4 = FAC-00002 (3.03) con la descripción y el MEMO esperados.
- 14E ✔ 14.36–14.49 (✘ de texto en 14.36: el API dice «Con «Arriba de un monto» (ABOVE_AMOUNT) indique un monto mayor que 0.»). M5 = OV-00017: n.º 1 aprobada por el Supervisor (C 6), despachada (EMP-00010), n.º 2 rechazada tras el 409. «Segunda aprobación» de vuelta en «No pide».
- 14F ✔ 14.50–14.55. M6 = OV-00018 (FARM 1, vendedor Ventas 2): IVU manual 11.5 % en PRUEBA-A (1.73) y luego quitado (vuelve a 0.15); total final 21.21.
- 14G ✔ 14.56–14.62. M7 = OV-00019 (FARMACIA 4, sin despachar), corrida #3, FAC-00003 (10.04). Base de facturación de vuelta en «Al despachar». 14.61: 409 «La recolección EMP-00001 ya está facturada (FAC-00001): no se puede deshacer.» 14.62a con un identificador inexistente (no hay órdenes de venta de otra compañía en la base). P: 14.63.

## Libreto 15 — Todo encadenado: terminado
✔ 15.1–15.6, 15.8, 15.10–15.23, 15.25–15.28, 15.30–15.32, 15.34 · ✘ 15.9 (posiciones sugeridas: 0 asignadas, 1 sin sugerencia; se puso PISO a mano) · ✘ 15.24 (el kárdex trae dos movimientos de despacho, −10 y −2, no uno de −12) · NE: 15.7 y 15.29 (QuickBooks Desktop; se contestó «Todavía no») · P: 15.33, 15.35.
PRUEBA-INT-1 (con foto) · PI = PO-00005 (200.00, «Recibida», «Exportada, por confirmar») · REC-00003 · PRUEBA-CADENA INT · PRUEBA-RUTA INT (titular Ventas 1) · precio especial 5.00 hasta 2026-12-31 · exención estatal PRUEBA-INT-E1 (hasta 2026-12-21) · I1 = OV-00020 (50.50 → 60.60 tras la modificación n.º 1) · EI = EMP-00011 · corrida #4 · FI = FAC-00004 (60.60). Análisis: ruta INT 60.00, cadena INT 60.00, diferencia 0.00; PRUEBA-INT-1 12 vendidas, existencia 88.

## TERMINADO — totales
412 pasos: ✔ 341 · ✘ 14 · a verificar en pantalla 46 · no ejecutados 11. Ningún error 5xx en 887 llamadas. Informe completo: `docs/pruebas/resultados/ejecucion-solutions-2026-12-01.md`.

## Segunda vuelta (2026-12-02) — lo que dependía de empacar: terminada
Con la tarifa STANDARD/BOX ya cargada, empacar funciona. ✔ 14.25, 14.26, 14.28 y «Unir al envío» de 14.33 · ✘ 14.27 (libreto): al bajar de 4 a 3 reabriendo el empaque la recolección se deshace entera, no vuelve a «Recolectada»; el envío sí se da de baja.
Documentos: envíos ORD-00001, ORD-00002 y ORD-00003 (dados de baja al reabrir) y ORD-00004 (activo); recolecciones EMP-00012 (OV-00013) y EMP-00013 (adición); adición OV-00021 de OV-00013; maestra EMP-00012 empacada. OV-00013 quedó con C 3, total 10.04.
Totales tras las dos vueltas: ✔ 344 · ✘ 15 · a verificar en pantalla 46 · no ejecutados 7 (952 llamadas, ningún 5xx).
