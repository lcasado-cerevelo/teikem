# 79 — Correos enviados: conteo, límites con aviso y cuenta de Brevo (plataforma)

<!-- kemi:staff -->

Pedido de Luis (2026-12-17). La plataforma **cuenta cada correo que sale** (por destinatario), el **administrador de la plataforma** pone **límites** (por toda la plataforma, por una compañía o por una cuenta de Brevo; por día, semana o mes) y recibe un **aviso al 80 % y otro al 100 %** por la campana y por correo. También escoge el **nombre de la variable de entorno** que tiene la llave de Brevo (una global y, si quiere, una por compañía). La llave **nunca** se guarda en la base ni se muestra.

La pantalla es **Correos enviados** (`/platform/email-usage`), en la web del personal. Se abre desde **Sistema › Ajustes de la compañía** (botón **Correos enviados**, solo para el administrador de la plataforma) o tocando el aviso en la campana.

## 1. Qué es y para quién

- **El administrador de la plataforma** (el superadministrador de Teikem, no el administrador de una compañía): ve el consumo de todas las compañías, crea los límites, recibe los avisos y cambia el nombre de la variable de la llave.
- **Las compañías** no ven nada de esto: sus administradores no tienen acceso, aunque tengan todos los permisos de su compañía.
- **Soporte**: la sección 9 trae cada mensaje con su código HTTP y qué hacer.

## 2. Quién puede

| Qué | Quién | Módulo |
|---|---|---|
| Ver el consumo, los límites, los avisos y la cuenta de Brevo | Administrador de la plataforma (política `PlatformAdmin`; usuario con «administrador de la plataforma») | Ninguno (es de la plataforma) |
| Crear, cambiar, encender, apagar y eliminar límites | Administrador de la plataforma | Ninguno |
| Cambiar o quitar el nombre de la variable de la llave de Brevo | Administrador de la plataforma | Ninguno |

- No hay permiso nuevo de compañía: es la misma regla que **Nueva compañía**. Cualquier otra sesión recibe **403**.
- La pantalla tampoco se pinta para quien no es administrador de la plataforma (sale «Sin permiso»).

## 3. Cómo se cuenta

| Regla | Detalle |
|---|---|
| Por destinatario | Un correo a 5 personas suma **5 destinatarios** y **1 correo**. Las direcciones repetidas o vacías no cuentan. |
| Qué correos | **Todos** los que salen de la plataforma: códigos de verificación y de contraseña, invitaciones al portal, avisos de las reglas, avisos a clientes y al consignatario, mensajes del consignatario, avisos del portal, informes programados, computadoras y redes de confianza, y el propio aviso de los límites. |
| Tipo | Se deduce del servicio que mandó el correo (columna **Tipo**). Uno que no se reconoce sale como **Otros**. |
| Compañía | La de la sesión o del aviso que se está procesando; si no hay, la del nombre del remitente cuando ese nombre es de una sola compañía; si no, **Sin compañía** (por ejemplo, el código del primer ingreso). |
| Cuenta de Brevo | El nombre de la variable con que salió la llave (sección 7); **Brevo:ApiKey** si salió de la configuración; **SMTP** el buzón local de desarrollo. |
| Qué cuenta contra el tope | Solo lo que salió por **Brevo** (el proveedor real). |
| Qué no cuenta | Lo del buzón local de desarrollo (Mailpit) y lo que no salió por falta de llave: se anota aparte en **No cuentan**. |
| Fallidos | Un envío que el proveedor rechaza se anota en **Fallidos** y **no** suma al tope (el error le llega igual al servicio que lo mandó, como siempre). |
| Ambiente de pruebas (TEST) | El desvío de TEST (`Email:RedirectTo`) cuenta normal: sale por Brevo. Se cuentan los destinatarios originales. |
| Qué se guarda | Solo totales por día: ni el contenido, ni las direcciones, ni la llave. |
| Transparente | Si contar falla, queda en el registro del servidor y el correo sale igual. Ningún servicio cambió su manera de mandar. |

Los días son del **calendario UTC** (el día empieza a medianoche UTC, que en Puerto Rico son las 8:00 p. m. del día anterior).

## 4. La pestaña «Consumo»

- **Filtros**: **Fechas** (Hoy, Ayer, Últimos 7 días, Esta semana, Semana pasada, Este mes —por omisión—, Mes pasado, Este año o Personalizado con calendario), **Agrupar** (Por día o Por mes), **Compañía** (o «Sin compañía»), **Tipo** y **Cuenta de Brevo**. Además el buscador libre.
- **Totales del período**: Destinatarios (los que cuentan), Correos, Fallidos y No cuentan.
- **Tabla**: Período, Compañía, Cuenta, Tipo, Destinatarios, Correos, Fallidos y No cuentan. Se ordena por cualquier columna y se exporta en Excel, CSV o PDF.
- El rango de fechas admite hasta **400 días**.

![Consumo](frontend/img/correos-enviados-consumo.png)

## 5. La pestaña «Límites»

Cada límite tiene:

| Campo | Valores | Regla |
|---|---|---|
| Nombre | Texto | Obligatorio, hasta 100 caracteres, único entre los límites que no se han eliminado. |
| Ámbito | **Toda la plataforma** (`PLATFORM`), **Una compañía** (`TENANT`) o **Una cuenta de Brevo** (`BREVO_ACCOUNT`) | Toda la plataforma suma todas las compañías y los correos sin compañía. Una compañía suma solo los suyos. Una cuenta de Brevo suma lo que salió con esa variable, sea de la compañía que sea. |
| Compañía | Una de las compañías | Solo con «Una compañía». |
| Cuenta de Brevo | El nombre de la variable o `Brevo:ApiKey` | Solo con «Una cuenta de Brevo». |
| Período | **Día**, **Semana** (lunes a domingo) o **Mes** | Calendario UTC. El consumo vuelve a cero al empezar el período siguiente (columna «Se reinicia el …»). |
| Tope (destinatarios) | Entero de 1 a 10,000,000 | Por ejemplo 300 para el plan gratis de Brevo (300 al día). |
| Estado | Activo o apagado | Un límite apagado no cuenta ni avisa (el consumo se sigue anotando). |

En la tabla se ve el **consumo del período** con una barra (verde, ámbar desde el 80 %, roja desde el 100 %), «X de Y», el porcentaje, cuándo se reinicia y los avisos del período («Avisó 80 %», «Avisó 100 %»). Se cambia con el lápiz, se apaga con el interruptor y se elimina con el bote de basura (deja de verse y de avisar; sus avisos quedan en el historial; el nombre se puede volver a usar).

![Nuevo límite](frontend/img/correos-enviados-limite.png)

![Límites](frontend/img/correos-enviados-limites.png)

## 6. Los avisos (80 % y 100 %)

| Regla | Detalle |
|---|---|
| Cuándo | Al llegar al **80 %** y al llegar al **100 %** del tope, **una sola vez por umbral y por período**. |
| Se revisa | Con cada correo que sale por Brevo y al **crear, cambiar o encender** un límite (si al guardar ya se pasó un umbral, el aviso sale en ese momento). |
| Cambiar el tope | Recalcula sin repetir ni perder: si ya salió el 80 % y se sube el tope, el 80 % no vuelve a salir en el mismo período; si se baja por debajo de lo consumido, sale lo que falte. |
| Los dos a la vez | Si un mismo envío cruza el 80 % y el 100 % (por ejemplo un correo de grupo), sale **un solo aviso**, el del 100 %; el 80 % queda como **Cubierto**. |
| A quién | A **todos los administradores de la plataforma** activos. |
| Por dónde | **La campana** (en cualquier compañía en que esté el administrador; lleva a esta pantalla) **y un correo**. |
| El correo | Va al mejor esfuerzo: gasta uno de los que se cuentan, y si Brevo ya no tiene cupo y falla, queda anotado («Falló») y la campana igual sale. Sin llave de Brevo, queda «Sin correo». El correo del aviso se cuenta (tipo «Aviso de límite de correos») pero **nunca** dispara otro aviso. |
| Idioma | El del administrador (español o inglés). |
| Qué dice | El límite, **qué compañía** (o «toda la plataforma», o «cuenta de Brevo» y el nombre de la variable), el porcentaje, «lleva X de Y destinatarios», el período (del … al …), cuándo se reinicia (UTC) y, si el límite no es de una compañía, **las 3 compañías que más enviaron** en el período. Al 100 % añade que los correos pueden dejar de salir si el proveedor se queda sin cupo. |

Ejemplo (español): «Correos: «Brevo diario» llegó al 80 % (toda la plataforma)» — «El límite «Brevo diario» (toda la plataforma) lleva 240 de 300 destinatarios (80 %) en el día, del 2026-12-17 al 2026-12-17. Se reinicia el 2026-12-18 (UTC). Las compañías que más enviaron: Advance Solutions (150), Advance Depot (60), Colavora (30).»

La pestaña **Avisos** lista los avisos (los más nuevos arriba): fecha, límite y a quién aplica, umbral, consumo de ese momento, período, cuántas campanas salieron y cómo terminó el correo (**Enviado**, **Falló**, **Sin correo** o **Cubierto**).

![Avisos](frontend/img/correos-enviados-avisos.png)

## 7. La cuenta de Brevo (nombre de la variable de la llave)

La llave de Brevo vive en una **variable de entorno del servidor** (como siempre). En esta pestaña solo se ve y se cambia el **nombre** de esa variable; nunca la llave, ni una parte de ella, ni si la variable existe.

| Qué | Detalle |
|---|---|
| Variable global | La usan todas las compañías que no tienen una propia. Vacía = se usa `Brevo:ApiKey` de la configuración del servidor, como hasta ahora. |
| Variable por compañía | Opcional: pisa la global para esa compañía (así una compañía puede usar otra cuenta de Brevo). Vacía = usa la global. |
| Nombre válido | Solo `Brevo__` seguido de 1 a 60 letras, números o guiones bajos (por ejemplo `Brevo__ApiKey` o `Brevo__ApiKey_Compania2`). Así no se puede apuntar a otras variables del servidor (`ConnectionStrings__…`, `PATH`, …). |
| Cuándo vale | Al guardar, si la variable **ya existe** en el servidor, vale al instante. Una variable **nueva** puesta en el servidor necesita **reiniciar el sitio (IIS)** para que la aplicación la vea. |
| Si la variable viene vacía | El correo sale con `Brevo:ApiKey` de la configuración (nada se rompe). |
| Bitácora | Cada cambio del nombre queda en la auditoría (solo el nombre, nunca un valor). |
| En el conteo | Cada envío anota con qué cuenta salió (el nombre de la variable o `Brevo:ApiKey`): eso permite el límite por cuenta de Brevo. |

![Cuenta de Brevo](frontend/img/correos-enviados-cuenta.png)

Para poner una variable nueva en el servidor: en Windows, **System Properties › Environment Variables**, en **System variables** con **New…** (nombre, por ejemplo `Brevo__ApiKey_Compania2`, y la llave como valor); luego reiniciar el sitio en **IIS Manager** (o la máquina). Después, en esta pestaña, escribir ese nombre en la compañía que la va a usar.

## 8. API (solo administrador de la plataforma)

| Método y ruta | Qué hace |
|---|---|
| `GET /api/v1/platform/email-usage?from&to&groupBy&tenant&kind&account` | Consumo (`groupBy` DAY o MONTH; `tenant` = PublicId o `none`). Por omisión, el mes en curso por día. |
| `GET /api/v1/platform/email-usage/limits` | Límites con su consumo del período, porcentaje, primer día, reinicio y avisos. |
| `POST /api/v1/platform/email-usage/limits` | Alta (`name`, `scope`, `tenantPublicId`, `accountKey`, `period`, `cap`, `isActive`). |
| `PUT /api/v1/platform/email-usage/limits/{publicId}` | Cambio (mismos campos). |
| `PUT /api/v1/platform/email-usage/limits/{publicId}/active` | Encender o apagar (`isActive`). |
| `DELETE /api/v1/platform/email-usage/limits/{publicId}` | Eliminar (204). |
| `GET /api/v1/platform/email-usage/alerts?take` | Historial de avisos (hasta 500; por omisión 200). |
| `GET /api/v1/platform/email-accounts` | Nombre global, nombre de cada compañía y la cuenta que usa cada una. |
| `PUT /api/v1/platform/email-accounts/global` | Cambiar el nombre global (`variable`; vacío = quitar). |
| `PUT /api/v1/platform/email-accounts/tenants/{publicId}` | Cambiar el de una compañía (vacío = quitar). |
| `DELETE /api/v1/platform/email-accounts/tenants/{publicId}` | Quitar el de una compañía (vuelve a la global). |

## 9. Mensajes y códigos

| Mensaje | Código | Cuándo y qué hacer |
|---|---|---|
| «El nombre del límite es obligatorio.» | 400 | Escriba un nombre. |
| «El nombre del límite admite como máximo 100 caracteres.» | 400 | Acórtelo. |
| «El ámbito no es válido: use PLATFORM (toda la plataforma), TENANT (una compañía) o BREVO_ACCOUNT (una cuenta de Brevo).» | 400 | Por el API: use uno de esos tres. |
| «Escoja la compañía del límite.» | 400 | Con «Una compañía», escoja la compañía. |
| «Solo un límite de una compañía lleva compañía.» | 400 | Por el API: no mande `tenantPublicId` con otro ámbito. |
| «Escriba la cuenta de Brevo del límite (el nombre de la variable, o Brevo:ApiKey).» | 400 | Con «Una cuenta de Brevo», escoja la cuenta. |
| «Solo un límite de una cuenta de Brevo lleva cuenta.» | 400 | Por el API: no mande `accountKey` con otro ámbito. |
| «El período no es válido: use DAY (día), WEEK (semana) o MONTH (mes).» | 400 | Por el API: use uno de esos tres. |
| «El tope debe ser un número entero mayor que 0.» | 400 | Escriba un entero, 1 o más. |
| «El tope admite como máximo 10,000,000 destinatarios.» | 400 | Bájelo. |
| «Ya hay un límite con ese nombre.» | 409 | Use otro nombre (o cambie el que ya existe). |
| «Compañía '…' no encontrada.» | 404 | La compañía no existe. |
| «Límite de correos '…' no encontrado.» | 404 | El límite se eliminó o el enlace es viejo: recargue. |
| «La fecha «desde» no puede ser posterior a «hasta».» | 400 | Corrija las fechas. |
| «El rango de fechas admite como máximo 400 días.» | 400 | Use un rango más corto. |
| «La agrupación no es válida: use DAY (por día) o MONTH (por mes).» | 400 | Por el API: use DAY o MONTH. |
| «El nombre de la variable no es válido: debe empezar con Brevo__ y seguir con 1 a 60 letras, números o guiones bajos (por ejemplo Brevo__ApiKey_Compania2).» | 400 | Corrija el nombre; la pantalla lo avisa antes de guardar. |
| (sin mensaje) | 403 | No es administrador de la plataforma. |

## 10. Casos frecuentes

- **Quiero que me avise antes de agotar los 300 diarios de Brevo**: cree un límite «Brevo diario», Toda la plataforma, Día, tope 300. Le avisa a los 240 y a los 300.
- **Cada compañía tiene su cuenta de Brevo**: ponga la variable de cada compañía en la pestaña Cuenta de Brevo y cree un límite por cuenta (ámbito «Una cuenta de Brevo»).
- **Una sola cuenta para todas las compañías, pero quiero saber cuál gasta más**: un límite de Toda la plataforma; el aviso dice las 3 compañías que más enviaron, y en Consumo se filtra por compañía.
- **Subí el tope después del aviso del 80 %**: el 80 % no se repite en ese período; el 100 % sale al llegar al tope nuevo.
- **El aviso dice «Sin correo»**: el servidor no tiene llave de Brevo (por ejemplo, el API de pruebas): solo salió la campana.
- **El aviso dice «Falló»**: Brevo rechazó el correo (a menudo porque ya no tiene cupo): la campana sí salió.
- **No veo el botón «Correos enviados»**: solo lo ve el administrador de la plataforma.
- **Cambié el nombre de la variable y siguen saliendo con la cuenta de antes**: si la variable es nueva en el servidor, hay que reiniciar el sitio (IIS). Mientras tanto se usa `Brevo:ApiKey` (la columna Cuenta del Consumo lo muestra).
