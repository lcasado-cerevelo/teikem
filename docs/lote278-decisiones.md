# Lote 278 — Órdenes de otro vendedor, contraseña en la venta y llave del teléfono

Fecha: 2026-12-30. Pedido de Luis. Se trabajó en `master`, en cuatro entregas: servidor de la orden ajena (`0a02f54`), servidor de la llave del teléfono y del envío sin contraseña en la web (`86eec9a`), app del vendedor (`bdaa99f`) y web (`8f2a1f2`).

**Estado al escribir este documento:** el servidor y la web están probados como dice la sección 2. Hay una **ronda 3 de revisión en curso**, pequeña, sobre textos en inglés: **no está cerrada**. Los humos y la prueba en un teléfono real están **sin hacer**.

## 1. Qué se construyó

**El problema.** Cada vendedor veía solo sus órdenes (2026-12-15), pero quien conocía el identificador de un borrador ajeno todavía podía modificarlo y solicitarlo. Además, la web pedía contraseña al enviar por un camino (el pedido guiado) y no por el otro (el formulario), y los pedidos tomados sin conexión no se solicitaban hasta que el vendedor entraba a la app y tocaba «Sincronizar».

**Tres cambios:**

| Cambio | En una frase |
|---|---|
| Orden de otro vendedor | Solo la cambia quien tiene el permiso nuevo `sales.editothers`, y firmando esa orden con su contraseña |
| Contraseña al enviar | En la web no se pide, por ningún camino; en el teléfono sí (huella o contraseña) |
| Llave del teléfono | El vendedor registra el teléfono una vez; los pedidos que firma sin señal suben y se solicitan solos |

**Base de datos** (dos secciones del 2026-12-30 al final de `Diseño/logistica-db-update.sql`; idempotentes):
- Permiso `sales.editothers` («Editar órdenes de otro vendedor», categoría Facturación). Se dio **una sola vez** (marca `D20261230_SALES_EDITOTHERS`) a los roles activos llamados `SalesOffice` y `TenantAdmin` de cada compañía y a sus plantillas. Solo agrega.
- `dbo.SalesOrderEditSignature`: una fila por firma (quién, cuándo, hasta cuándo).
- `dbo.SalesDeviceKey`: la llave pública de cada teléfono registrado, con su protección y, si se quitó, cuándo y por qué. Una sola activa por compañía, persona y teléfono. Nunca se borra.
- `CK_SalesOrder_SubmittedWithAuth` admite además `DEVICE_KEY`.
- Dos tipos de entidad para la bitácora: `SALES_ORDER_SIGNATURE` y `SALES_DEVICE_KEY`.

**Servidor:**
- **Una sola regla, en un solo lugar** (`SalesOrderAccess`): quién ve y quién edita una orden. La usan todas las escrituras de la orden (editar, líneas, solicitar, enviar, firma del cliente, borrar, cancelar, pedir autorización y retirarla, modificaciones y sus adjuntos, adiciones, confirmar o descartar lo pendiente) y también los adjuntos, contactos, campos personalizados e historial que cuelgan de la orden.
- Respuestas: **404** «Orden de venta no encontrada.» a quien no la ve; **403** `sales_edit_others_forbidden` a quien la ve sin el permiso; **403** `edit_signature_required` a quien tiene el permiso y no ha firmado.
- `POST /sales-orders/{id}/edit-signature`: la firma. Vale **15 minutos**, para esa orden y esa persona. La contraseña equivocada cuenta para el bloqueo de la cuenta.
- `sales.editothers` trae implícito `sales.viewall`.
- `POST /sales-orders/{id}/submit` acepta `authMethod = WEB`: sin contraseña, mismo camino que `/request`; la orden queda sin `submittedWithAuth`.
- Llave del teléfono: registrar (`POST /sales-orders/device-keys`, con contraseña), listar y quitar las propias, y listar y quitar las de un usuario (`admin.users`). Se quitan solas al cambiar o restablecer la contraseña, al desactivar la cuenta y al dejar de ser miembro de la compañía.
- `POST /sync/sales/orders`: el pedido que trae la firma de un teléfono registrado se **solicita sin otra confirmación**. Si la firma no vale, el pedido queda como borrador con su motivo (`device_signature_invalid`, `device_key_revoked`, `device_key_not_registered`, `confirmation_required`) y la app lo reenvía con la confirmación de siempre.
- Mensajes nuevos con su inglés en `Localization/en/firma-de-edicion.json` y `llave-del-telefono.json`.

**Web:**
- Aviso de la orden de otro vendedor en la ficha, en el borrador y en el pedido guiado (gris sin permiso, ámbar con «Firmar», verde con la hora hasta la que vale la firma) y la ventana **«Firmar para editar {número}»**, que se abre sola antes de cada acción y la repite al firmar.
- **Pedido guiado**: «Enviar pedido» ya no abre la ventana de la contraseña.
- **Formulario de la orden**: deja **dibujar la firma** del cliente que la exige. Antes solo se podía en el pedido guiado.
- **Ficha del usuario**: bloque **«Teléfonos que firman pedidos»**, con «Quitar».
- Sesiones y MFA: la ayuda de «Confirmación del envío del pedido» dice que aplica a la app del teléfono.
- Aparte, arreglos de pantalla que entraron en la misma entrega: la tabla «Jornadas» de la ruta del vendedor tiene tres formas según el ancho (completa, compacta y tarjetas), y los recorridos Playwright que quedaban pendientes se pusieron al día.

**App del vendedor (`app-movil`):**
- **Registrar el teléfono** (Perfil → «Este teléfono», o la oferta después de entrar): con la contraseña; protegido con la huella o el rostro del teléfono, o con un **PIN de la app de 4 a 6 dígitos** si el teléfono no tiene huella.
- Al **«Guardar para enviar»** se pide la huella o el PIN y el pedido queda firmado. La sincronización automática lo sube y el servidor lo solicita; el teléfono avisa «Pedido {número} enviado».
- **5 PIN equivocados seguidos borran el registro.** «Cambiar PIN» y «Quitar registro» en Perfil.
- En «Pendientes de enviar»: «Firmar N pedido(s) para que suban solos» para los que quedaron sin firmar, y el motivo con «Confirmar y enviar» cuando el servidor no acepta una firma.

## 2. Cómo se probó

| Qué | Resultado |
|---|---|
| Suite completa del servidor (`dotnet test`), ronda 2 | **8 674 pasan y 0 fallan** |
| Pruebas del lote en el servidor | `SalesEditOthersTests` y `SalesDeviceKeyTests` |
| Web: `npm run check` | En verde: 456 archivos de prueba, 4 689 pruebas y build |
| Web: recorrido `web-app/e2e/orden-de-otro-vendedor.spec.ts` | Pasa en escritorio y a 360 px, contra un API de pruebas sin correo |
| Capturas de la web (`docs/manual/frontend/img/l278-web-*.png`) | Miradas: claro, oscuro, inglés y 360 px |
| App del vendedor: tipos | Sin errores |
| App del vendedor: pruebas | 23 suites pasan |
| App del vendedor: paridad de idiomas | En verde |
| App del vendedor: recorrido visual de las pantallas de la llave | Hecho en el navegador con un servidor simulado; capturas miradas (`l278-app-*.png`) |
| Manual: `npm run check:parity` y `npm run help:index` | Ver sección 7 |

**No se probó:**
- **Nada de la llave del teléfono en un teléfono real ni en un emulador.** Falta comprobar en iPhone y en Android: el registro, la huella o el rostro, el almacén seguro del sistema (Keychain y Keystore), la firma al guardar sin señal, y la subida y la solicitud con la app en segundo plano y cerrada.
- **Los humos** (`scripts/smoke*.sh`) no se corrieron con este lote.
- **La ronda 3 de revisión** (textos en inglés) sigue abierta. Una muestra de lo que revisa: en la captura en inglés de la ventana de la firma, el error de la contraseña sale en español («Contraseña incorrecta.»).

## 3. Decisiones a revisar por Luis

a. **El supervisor de ventas ya no modifica las órdenes de sus vendedores.** El permiso `sales.editothers` lo traen la Oficina de ventas y el Admin de compañía. El supervisor sigue viendo todas las órdenes, pero solo cambia las suyas. Si se quiere que las cambie, se le agrega el permiso al rol; firmará con su contraseña. Esto cambia lo que el supervisor podía hacer desde el Lote 249.
b. **La oficina no cancela órdenes de otro vendedor, aun firmando.** La firma no da permisos, y la Oficina de ventas no trae `sales.cancel`. Si la oficina debe cancelar, hay que darle ese permiso.
c. **La firma de edición vale 15 minutos y no se configura.** Alcanza para revisar y guardar sin firmar en cada acción; es corta para que una computadora desatendida no quede autorizada.
d. **En la web no se pide contraseña para solicitar ni enviar.** Razón: en la web el cliente no está delante para firmar. Quien use la web desde el teléfono para no confirmar pierde la firma del cliente. El servidor no puede saber desde dónde le hablan: cualquiera con `sales.create` puede mandar `WEB`, igual que podía llamar a `/request`.
e. **La política «Confirmación del envío del pedido» ya solo cambia la app del teléfono.** Los modos «Una vez por ventana» y «Desde la red preferida» siguen existiendo, pero en la web no hacen nada.
f. **La firma dibujada del cliente se pide por los dos caminos**, y ahora el formulario también deja dibujarla.
g. **La firma del teléfono no caduca.** Un pedido firmado sin señal se solicita cuando vuelva la señal, aunque pasen días. Lo que la corta es quitar el registro del teléfono.
h. **Teléfono sin huella: PIN de la app.** De 4 a 6 dígitos, solo de esa app y ese teléfono. Cinco fallos seguidos borran el registro. El servidor no puede comprobar cómo protege el teléfono su llave: «Huella» o «PIN» es lo que el teléfono declara.
i. **La firma del teléfono cubre el cliente, los productos y las cantidades** (y la compañía, la persona y la revisión del pedido). **No cubre** la forma de pago, la entrega, las notas ni los precios; el servidor los valida como siempre.
j. **Con la app totalmente cerrada la subida no está garantizada.** En Android el sistema corre la tarea cada 15 minutos o más; en iPhone puede no correrla. Con la app abierta, o al abrirla con señal, sube siempre. Además hace falta que la sesión de la app siga viva.
k. **Si un teléfono se pierde, hay que quitarlo de la lista** (ficha del usuario, o cambiar la contraseña de la persona). Mientras siga en la lista, quien lo tenga y pase la huella o sepa el PIN puede enviar pedidos a nombre de esa persona.
l. **Cambiar la contraseña quita todos los teléfonos de la persona.** El vendedor tiene que registrar su teléfono otra vez; los pedidos firmados que estaban pendientes se confirman con «Confirmar y enviar».
m. **La ficha de la orden en la web no dice «Confirmado con…» en una orden que subió con la firma del teléfono.** Se reconoce por el comentario del historial «Solicitada con la firma del teléfono {nombre}.». Si se quiere un renglón propio, es un cambio pequeño de pantalla.
n. **Quien no es el dueño por oficio no firma.** Aprobar o rechazar modificaciones y autorizaciones, almacén, backorders, despacho, facturación y rechazar un prospecto no pasan por la regla de la orden ajena.

## 4. Para el despliegue

- Las dos secciones del 2026-12-30 de `Diseño/logistica-db-update.sql` se aplican **solo con `db-update`**.
- **Avisar antes a los supervisores de ventas** (decisión a) y a la oficina (decisión b).
- Publicar la app del vendedor **después** del servidor: la app nueva necesita los endpoints de la llave.
- **No dar por buena la llave del teléfono en producción hasta probarla en un teléfono real.** Mientras no se registre ningún teléfono, los pedidos sin conexión siguen como antes («Sincronizar» y una confirmación).

## 5. Qué quedó fuera

- La prueba en teléfono real o emulador (iPhone y Android).
- Los humos del lote.
- El cierre de la ronda 3 de revisión (textos en inglés).
- Un renglón «Confirmado con la firma del teléfono» en la ficha de la orden de la web (decisión m).
- Que la firma del teléfono cubra la forma de pago, la entrega o los precios (decisión i).
- Una vigencia configurable de la firma de edición o de la firma del teléfono: Luis pidió dejarlo abierto.

## 6. Dudas de contenido al documentar

- **Captura en inglés con un error en español**: la ventana de la firma en inglés muestra «Contraseña incorrecta.». Está en el manual en inglés tal como salió; es de lo que revisa la ronda 3.
- **Orden que subió con la firma del teléfono**: la web no tiene texto para `DEVICE_KEY` en «Confirmación del envío» (decisión m); el manual lo dice así.

## 7. Documentación

- Manual: [18 §30, §31, §32 y §36](manual/18-ordenes-de-venta.md) (envío sin contraseña en la web, de quién es una orden y la firma de edición), [48 §2, §4, §6 y §8](manual/48-pedido-guiado.md) (el pedido guiado ya no pide contraseña en la web), [75 §14](manual/75-ventas-sin-conexion.md) (la llave del teléfono, con sus límites) y sus referencias en §4 y §12, [45](manual/45-app-movil.md) (la app del vendedor), [68 §4.3](manual/68-ruta-del-vendedor.md) (las tres formas de la tabla «Jornadas»), [01 §3.3](manual/01-plataforma-y-seguridad.md) (el permiso nuevo y los teléfonos del usuario) y [F10 §2.2 y §2.4](manual/frontend/f10-seguridad-y-auditoria.md).
- Pantallas: [L278](manual/frontend/l278-orden-de-otro-vendedor-y-llave-del-telefono.md), con 28 capturas `l278-*.png` (web y app) en español y en inglés.
- Se retiraron del manual las capturas de la ventana de contraseña al enviar en la web (`l228-contrasena`, `l261-web-enviar-ventana`, `l261-web-enviar-siempre`, `l261-web-orden-sesion`, `l271-web-enviar-solo-contrasena`) y se reescribieron esos pasos. Los archivos de imagen no se borraron.
- FAQ: sección «Lote 278 — Órdenes de otro vendedor, contraseña en la venta y llave del teléfono» en `docs/manual/faq.md`, con cada mensaje nuevo y qué hacer; dos respuestas anteriores (Lotes 261 y 271) llevan la nota de que la web ya no pide contraseña.
- Nada de esto se marcó para el portal del cliente: no cambia nada de lo que el cliente ve.
- Todo con su versión en `docs/manual/en`; `npm run check:parity` pasa y los cuatro índices de Kemi se regeneraron con `npm run help:index`.
