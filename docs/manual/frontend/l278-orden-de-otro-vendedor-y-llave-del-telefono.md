# Orden de otro vendedor, envío sin contraseña en la web y llave del teléfono (pantallas, Lote 278)

Para el personal. Las reglas, el API y los mensajes de error exactos están en [18 §36 — Órdenes de otro vendedor](../18-ordenes-de-venta.md#36-órdenes-de-otro-vendedor-el-permiso-y-la-firma-con-contraseña-lote-278-2026-12-30), [18 §30](../18-ordenes-de-venta.md#30-confirmar-el-envío-del-pedido-siempre-con-la-ventana-de-la-sesión-o-desde-la-red-preferida-lote-261) (envío sin contraseña en la web) y [75 §14 — La llave del teléfono](../75-ventas-sin-conexion.md#14-la-llave-del-teléfono-pedidos-sin-conexión-que-suben-y-se-solicitan-solos-lote-278-2026-12-30). Las capturas usan datos de prueba.

## Órdenes de venta › la orden de otro vendedor

Contabilidad → Ventas → Órdenes. El aviso sale arriba de la ficha, de la ventana del borrador y del pedido guiado cuando la orden es de otro vendedor. No sale en las órdenes propias.

| Quién mira | Aviso | Qué puede hacer |
|---|---|---|
| Sin `sales.editothers` (por omisión, el supervisor) | Gris: «Esta orden es de {vendedor}: puede verla, pero no cambiarla. Solo quien tiene permiso para editar órdenes de otro vendedor puede hacerlo.» | Ver. No hay botones de edición |
| Con `sales.editothers` (por omisión, la oficina y el administrador), sin firmar | Ámbar: «Esta orden es de {vendedor}. Para cambiarla, firme con su contraseña.» y el botón **Firmar** | Firmar y después editar |
| Con el permiso, ya firmada | Verde: «Esta orden es de {vendedor}. Firma vigente hasta las {hora}» | Editar hasta esa hora |

![El borrador de otra vendedora visto por la oficina: el aviso ámbar con «Firmar»](img/l278-web-aviso.png)

![Una orden ya solicitada de otra vendedora: el aviso y «Modificar», que pide la firma antes de abrir](img/l278-web-ficha.png)

![El supervisor ve la orden en solo lectura](img/l278-web-bloqueada.png)

![El aviso verde con la hora hasta la que vale la firma](img/l278-web-firmada.png)

A 360 px el aviso ocupa el ancho y el botón **Firmar** queda debajo del texto.

![El aviso a 360 px](img/l278-web-movil-aviso.png)

## La ventana «Firmar para editar {número}»

Se abre al tocar **Firmar** o, sola, al guardar, solicitar, modificar, cancelar, borrar o agregar una adición en una orden de otro vendedor sin firma vigente.

1. Escriba su **contraseña** (la misma con la que entra a Teikem). El campo tiene el ojito para verla y no se guarda en el navegador.
2. Si la compañía exige MFA, escriba también el **código**.
3. Toque **Firmar**. La pantalla sigue con lo que usted estaba haciendo; lo escrito no se pierde.

- La ayuda dice: «Es la contraseña con la que usted entra a Teikem. La firma vale unos minutos, solo para esta orden, y queda registrada a su nombre.» La firma vale **15 minutos**.
- Sin contraseña: «Firme con su contraseña para editar la orden de otro vendedor.» Con la contraseña equivocada: «Contraseña incorrecta.» (cuenta para el bloqueo de la cuenta).
- **Cancelar** o la tecla Escape cierran solo esta ventana; el borrador de debajo queda abierto con lo escrito.

![La ventana de la firma con «Contraseña incorrecta.»](img/l278-web-firma.png)

![La ventana de la firma en el tema oscuro](img/l278-web-firma-oscuro.png)

![La ventana de la firma a 360 px](img/l278-web-movil-firma.png)

## Pedido guiado › paso 4: «Enviar pedido» sin contraseña

Contabilidad → Ventas → **Con asistente**. Desde el Lote 278, **«Enviar pedido»** envía el pedido sin abrir la ventana de la contraseña. Bajo el resumen dice: «Enviar pedido» valida el inventario y el crédito y reserva. Si el pedido es de otro vendedor, el aviso de arriba sale también aquí.

![El paso 4: ya no hay ventana de contraseña](img/l278-web-enviar.png)

![El paso 4 de un pedido de otra vendedora, ya firmado: «Firma vigente hasta las 3:22 p. m.»](img/l278-web-guiado.png)

## Orden de venta › formulario: la firma del cliente

Contabilidad → Ventas → **Nueva orden** (o abrir un borrador con el formulario). Cuando el cliente exige el nombre y la firma de quien autoriza el pedido, el formulario muestra **«Firma de quien autoriza *»**: se dibuja con el ratón o con el dedo y **Borrar firma** la repite. Bajo el cuadro dice «La firma es obligatoria para este cliente.». Sin el nombre o la firma, **Solicitar…** avisa y no sigue.

![El formulario con la firma dibujada](img/l278-web-clasico.png)

## Sistema › Roles y usuarios › ficha del usuario: «Teléfonos que firman pedidos»

Sistema → Roles y usuarios → Usuarios → **Editar**. Necesita `admin.users` y el módulo Órdenes de venta.

- Cada teléfono: su nombre, **Huella** o **PIN**, «Desde {fecha y hora}» y el botón **Quitar**.
- **Quitar** pide confirmar: «Los pedidos que ese teléfono suba sin conexión ya no entrarán firmados: la persona tendrá que confirmarlos con su contraseña o su huella, o registrar el teléfono otra vez.»
- Sin teléfonos: «Ningún teléfono registrado.»
- Aquí no se registran teléfonos: eso se hace desde el teléfono.

![La ficha del usuario con un teléfono registrado](img/l278-web-telefonos.png)

![Sin teléfonos registrados](img/l278-web-telefonos-vacio.png)

![El bloque a 360 px](img/l278-web-movil-telefonos.png)

## App del vendedor › registrar el teléfono

La app lo ofrece después de entrar, con señal. También está en **Perfil → «Este teléfono»**.

![La oferta: «Registrar este teléfono para firmar pedidos»](img/l278-app-oferta.png)

![Con huella: solo la contraseña](img/l278-app-registro-huella.png)

![Sin huella: la contraseña y un PIN de la app de 4 a 6 dígitos](img/l278-app-registro-pin.png)

![La misma pantalla en el tema oscuro](img/l278-app-registro-pin-oscuro.png)

![«Listo: este teléfono ya firma tus pedidos.»](img/l278-app-registro-listo.png)

## App del vendedor › firmar al guardar y «Pendientes de enviar»

Al tocar **«Guardar para enviar»** la app pide la huella o el PIN de la app. El pedido firmado sube y se solicita solo cuando hay señal.

![«Firma el pedido con tu PIN»](img/l278-app-pin-firmar.png)

![«PIN incorrecto. Te quedan 4 intento(s).»](img/l278-app-pin-incorrecto.png)

![El pedido ya subió solo: «Enviada · OV-…»](img/l278-app-pendientes-enviado.png)

![Un pedido sin firmar: «Firmar 1 pedido(s) para que suban solos»](img/l278-app-pendientes-sin-firmar.png)

![El servidor no aceptó la firma: el pedido queda «Falta confirmar» con el motivo](img/l278-app-rechazo-lista.png)

![El detalle del pedido: «Confirmar y enviar» o «Registrar este teléfono»](img/l278-app-rechazo-hoja.png)

## App del vendedor › Perfil › «Este teléfono»

![Registrado con huella: «Quitar registro»](img/l278-app-panel-huella.png)

![Registrado con PIN: «Cambiar PIN» y «Quitar registro»](img/l278-app-panel-pin.png)

![Sin registrar: «Registrar este teléfono»](img/l278-app-panel-sin-registrar.png)

## Qué no se ha probado

Las capturas de la web salen del recorrido `web-app/e2e/orden-de-otro-vendedor.spec.ts` contra un servidor de pruebas sin correo. Las de la app salen de un recorrido visual en el navegador con un servidor simulado: **la app no se ha probado todavía en un teléfono real** (el registro, la huella, el almacén seguro y la subida con la app cerrada).
