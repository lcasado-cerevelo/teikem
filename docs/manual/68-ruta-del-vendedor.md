# 68 — Ruta del vendedor en campo: la jornada en la app y el informe de visitas

<!-- kemi:staff -->

Lote 256 (2026-12-04). El vendedor abre una **jornada** en la app móvil, registra a qué clientes visita y, si quiere, deja que la app guarde su camino. La gerencia de ventas lo revisa en **Análisis → Análisis de ventas → «Ruta del vendedor»**: qué clientes visitó cada vendedor, cuánto tiempo estuvo en cada uno, cuántos kilómetros recorrió, qué vendió ese día y a qué clientes asignados no ha ido. Es **solo del personal** de la compañía: el portal del cliente no lo ve ni se entera.

## 1. Qué es y para quién

- **El vendedor** (la persona que sale a visitar clientes) usa la app móvil del personal, en la puerta **Ruta de visitas** del Inicio.
- **La gerencia de ventas** (supervisor, oficina de ventas, administración) usa la web, en la pestaña **Ruta del vendedor** de Análisis de ventas.
- **Una jornada** es el rato en que el vendedor está «de salida»: la abre al salir y la termina al terminar. **La app solo registra la ubicación con la jornada abierta.** Fuera de la jornada no manda nada, ni en segundo plano.
- **Una visita** es un cliente al que el vendedor llegó durante la jornada, con la hora de llegada, la de salida y el punto donde estaba.

## 2. Permisos y módulo

| Qué | Permiso | Módulo | Quién lo tiene de fábrica |
|---|---|---|---|
| Abrir la jornada, registrar llegadas y salidas, terminar la jornada (app móvil) | `sales.fieldtrack` («Registrar la ruta de visitas desde la app») | Órdenes de venta (`SALES_ORDERS`) | Los roles Ventas, Supervisor de ventas y Oficina de ventas, y el administrador. A los roles que ya estaban creados en cada compañía se les dio a quien ya tenía `sales.create` o `sales.analysis.manage` (el cambio solo agrega permisos) |
| Ver el informe «Ruta del vendedor» (web) | `sales.analysis.view` («Análisis de ventas: ver»); también sirve `sales.analysis.manage` | Órdenes de venta (`SALES_ORDERS`) | Los que ya ven el análisis de ventas (supervisor, oficina, administración) |

- Sin `sales.fieldtrack` **no sale** la puerta **Ruta de visitas** en el Inicio de la app, y el servidor responde 403 a cualquier llamada de la jornada.
- Sin `sales.analysis.view` no sale la pestaña **Ruta del vendedor** y, si alguien abre el enlace directo, ve «Su usuario no tiene acceso al informe de la ruta del vendedor. Pídalo a su administrador (permiso «Análisis de ventas: ver»).»
- El vendedor **solo ve y toca sus propias jornadas**: la de otra persona (o de otra compañía) responde «Jornada '…' no encontrada.» (404), igual que una que no existe.
- Se necesita además el permiso de uso de la app móvil (`mobile.use`), como para cualquier otra puerta de la app.

## 3. En la app: la jornada

![El Inicio de la app con la puerta «Ruta de visitas»](frontend/img/l256-app-inicio-es-light.png)

### 3.1 Los dos modos

Al pulsar **Iniciar jornada** la app pregunta «¿Cómo quiere registrar su recorrido?» y ofrece dos modos:

| Modo | Qué hace la app | Cuándo conviene |
|---|---|---|
| **Persígueme** | Guarda el camino por donde pasa (un punto cada 5 minutos o cada 100 metros, lo que ocurra primero), también con la pantalla apagada, mientras la jornada esté abierta. Además puede pulsar «Llegué a un cliente» y la app le avisa cuando se detenga junto a un cliente. | Cuando la gerencia quiere ver el recorrido y los kilómetros reales. |
| **Solo llegadas** | No sigue el camino. Toma la ubicación solo cuando el vendedor pulsa «Llegué a un cliente». | Cuando basta con saber a qué clientes fue y a qué hora. |

Los números (5 minutos, 100 metros, 75 metros, 3 minutos, 50 metros) los define el servidor y la app los lee al abrir; hoy son los que se dicen en este capítulo.

### 3.2 Primera vez: el aviso de privacidad y el permiso del teléfono

![El aviso «Su ubicación durante la jornada»](frontend/img/l256-app-aviso-es-light.png)

- La **primera vez** la app muestra «Su ubicación durante la jornada»: qué se recoge, para qué, cuándo y por cuánto tiempo. Hay que pulsar **Aceptar** para seguir; con **No** no se inicia la jornada («Sin aceptar el aviso de privacidad no se inicia la jornada.»).
- Después el teléfono pide el permiso de ubicación. Para **Persígueme** con la pantalla apagada hay que escoger **«Permitir todo el tiempo»**. Si solo se da el permiso «mientras la app esté abierta», la app avisa «Sin «Permitir todo el tiempo», su camino se registra solo mientras la app esté abierta.» y guarda el camino únicamente mientras está a la vista.
- Si el vendedor no da ningún permiso: «Sin permiso de ubicación no se puede registrar la jornada. Actívelo en los ajustes del teléfono.» Si lo retira con la jornada abierta, la pantalla dice «La app no tiene permiso de ubicación: su camino no se está registrando.» con el botón **Dar permiso**.

### 3.3 Abrir la jornada

1. En el Inicio, tocar **Ruta de visitas**.
2. Escoger el modo y pulsar **Iniciar jornada**.
3. La tarjeta de arriba dice **Jornada abierta**, el modo y «Desde las 8:05 a. m.». En Persígueme se ve también el aviso permanente del teléfono «Jornada de visitas abierta» («Registrando su ruta de visitas.»): es normal y no se puede quitar mientras dure la jornada.

Cada persona tiene **una sola jornada abierta a la vez**. Si abre otra sin terminar la anterior (por ejemplo, desde otro teléfono), la anterior se cierra sola en ese momento y en el informe sale «Se cerró sola».

### 3.4 «Llegué a un cliente»

![Buscar el cliente al que llegó](frontend/img/l256-app-llegue-es-light.png)

1. Pulsar **Llegué a un cliente**. La app toma la ubicación del vendedor en ese momento.
2. En «¿A qué cliente llegó?» buscar por número, nombre o teléfono («Número, nombre o teléfono») y **tocar el cliente**. Al tocarlo se registra la visita con la ubicación de ese momento.
3. La app confirma «Visita a Farmacia Norte registrada.» y la visita sale en **Visitas de hoy**, con «Cliente 1042» y la hora de llegada.

**La ubicación del cliente se actualiza.** En una llegada manual, el punto donde estaba el vendedor **pasa a ser la ubicación del cliente** (la que usa la app para sugerir paradas y la que muestra el informe). Entonces la app dice «Visita a … registrada. Se actualizó la ubicación del cliente con el punto donde está usted.» y la visita lleva la marca **Ubicación del cliente actualizada**. Si el cliente ya tenía una ubicación, la app agrega «Estaba a 35 m de la ubicación que tenía el cliente.» y **la ubicación anterior se guarda en la visita**, por si el vendedor se equivocó de cliente o no estaba parado frente al local. Un cliente que no tenía ubicación la recibe con la primera visita.

**Importante:** hoy la visita **no se puede borrar ni corregir desde la app ni desde la web**. Si el vendedor se equivocó de cliente, la visita queda registrada y la ubicación del cliente quedó cambiada; el punto anterior está guardado en la visita (columna «Distancia a la ubicación anterior» del informe) y quien lo necesite lo pide al equipo técnico. Vea la FAQ.

### 3.5 La sugerencia «¿Registrar la visita?» (solo en Persígueme)

![La sugerencia de visita y las visitas de hoy](frontend/img/l256-app-jornada-es-light.png)

Si el vendedor **se queda parado** (al menos 3 minutos dentro de unos 50 metros) cerca de un cliente con ubicación conocida (a 75 metros o menos), la app pregunta en pantalla: «Llegaste a Farmacia Norte. ¿Registrar la visita?» con **Sí, registrar** y **No**.

- **Sí, registrar:** se registra la visita con el origen **Sugerida**. **No cambia la ubicación del cliente**, que ya era conocida. Si no se pudo registrar: «No se pudo registrar la visita. Regístrela con «Llegué a un cliente».»
- **No:** la app **no vuelve a preguntar por ese cliente durante 2 horas**.
- Con la app abierta la pregunta sale en la pantalla; con la app en segundo plano el teléfono muestra un aviso y, al tocarlo, se abre «Ruta de visitas» con la pregunta. Solo funciona con clientes que **ya tienen ubicación** (por eso la primera visita a un cliente siempre es manual).

### 3.6 Marcar la salida

En **Visitas de hoy**, cada visita sin salida trae **Marcar salida**. Al pulsarla se guarda la hora de salida (la visita muestra «Llegada 9:32 a. m. · Salida 10:05 a. m.»). **Es opcional:** si el vendedor no la marca, el informe **estima** la salida (ver la sección 5.4) y la rotula «estimada».

### 3.7 Terminar la jornada

Pulsar **Terminar jornada** y confirmar en «Terminar la jornada»: «La app deja de registrar su ubicación y envía lo que tenga pendiente. ¿Confirma?» (botones **Terminar** y **Cancelar**). La app sube lo que tenía guardado, deja de registrar y dice «Jornada terminada. La app ya no registra su ubicación.»

- **Cerrar sesión en la app también cierra la jornada** (sube lo pendiente y la cierra en el servidor; sin señal no se bloquea el cierre de sesión).
- Si el vendedor **olvida terminarla**, la jornada sigue abierta: el informe la muestra como «Abierta» y sus minutos siguen corriendo hasta que la termine o abra otra (que cierra la anterior). Mientras siga abierta, el teléfono sigue registrando.

### 3.8 Sin señal

- Los puntos del camino se **guardan en el teléfono** y se suben por lotes (cada 5 minutos, al volver a abrir la app y al terminar la jornada). La pantalla muestra «Puntos guardados por enviar: N». Un lote que llega a medias no se duplica.
- El servidor **sigue aceptando puntos y visitas de una jornada ya cerrada hasta 24 horas después del cierre**; pasado ese tiempo responde «La jornada se cerró hace más de 24 horas: ya no recibe puntos ni visitas.»
- Pulsar **Llegué a un cliente** o **Iniciar jornada** sin señal da «Sin señal. Intente de nuevo cuando tenga conexión.» (con **Reintentar**). Si el teléfono no logra ubicar al vendedor: «No se pudo obtener su ubicación. Salga a un lugar abierto e intente de nuevo.»
- Si la compañía le quitó el permiso `sales.fieldtrack`: «No tiene permiso para registrar la ruta de visitas en esta compañía.»

### 3.9 Privacidad: qué se guarda, cuándo y por cuánto tiempo

- **Qué:** latitud, longitud, precisión, velocidad y hora de cada punto, y la ubicación de cada llegada.
- **Cuándo:** **solo con la jornada abierta.** Al terminarla (o al cerrar sesión) la app deja de registrar. En «Solo llegadas» únicamente en el instante de cada llegada.
- **Cada cuánto:** en Persígueme, un punto cada 5 minutos o cada 100 metros (se descartan los puntos con precisión peor que 200 metros).
- **Cuánto tiempo:** los **puntos del camino se borran a los 60 días**. Las jornadas y las visitas **se quedan**: son el registro del informe.
- **Quién lo ve:** quien tenga `sales.analysis.view` en la compañía. El borrador del aviso para los vendedores está en `docs/aviso-privacidad-vendedor-borrador.md` (pendiente de revisión legal).

### 3.10 «Registrar visita (sin GPS)»: una visita sin rastreo

Para anotar que el vendedor estuvo en una farmacia **sin encender el GPS ni abrir una jornada** (por ejemplo, sin señal de ubicación, o porque no quiere que lo sigan). Mismo permiso (`sales.fieldtrack`) y módulo que el resto de la ruta. **No pide permiso de ubicación, no inicia seguimiento y no cambia la ubicación del cliente.**

![«Registrar visita»: el cliente, cuándo llegó y si ya salió](frontend/img/l5sr-app-registrar-hace-30-es-claro.png)

1. En **Ruta de visitas** pulsar **Registrar visita (sin GPS)** (sale con o sin jornada abierta; sin jornada, bajo «Visitas sin rastreo»).
2. Buscar y tocar el cliente (el mismo buscador de «Llegué a un cliente»).
3. **¿Cuándo llegó?** Ahora, Hace 15 min, Hace 30 min o Hace 60 min (por omisión, Ahora). **¿Ya salió?** «Sigo aquí» (por omisión; se marca la salida después con **Marcar salida**) o «Ya salí (ahora)» (solo si la llegada no fue «Ahora»).
4. **Registrar.** La app dice «Visita a {cliente} registrada sin rastreo.» y la visita sale con el distintivo **Sin rastreo**.

A dónde va la visita:

- **Con una jornada abierta** (Persígueme o Solo llegadas): a esa jornada, sin ubicación (no corta el camino ni cuenta en los km).
- **Sin jornada abierta:** a la jornada **«Sin rastreo»** del día del vendedor, que el sistema crea ya cerrada (no se abre nunca ni registra nada) y que va de la primera llegada a la última salida (o llegada) de ese día. Sin jornada abierta, la pantalla lista las **visitas sin rastreo de hoy** con su **Marcar salida**.

La llegada puede ser de hasta 24 horas atrás. Reintentar la misma visita (mismo cliente y misma hora) no la duplica. Endpoints: `POST api/v1/sales-field/visits` (`{clientId, arrivedAtUtc?, leftAtUtc?, note?}`), `GET api/v1/sales-field/visits/untracked` (las de hoy) y `POST api/v1/sales-field/visits/{visitId}/leave` (la salida sin decir la jornada). La fecha y las horas se corrigen con **Corregir horas** (3.11).

### 3.11 Duración de la visita y «Corregir horas»

Cada visita de hoy muestra su **duración** y de dónde sale: **Medida** (el vendedor marcó la llegada y la salida), **Estimada** (no marcó la salida: el sistema la estimó, ver 5.4) o **Ajustada a mano** (el vendedor corrigió las horas). Una visita sin salida y sin con qué estimarla no muestra duración.

![«Corregir fecha y horas» de una visita](frontend/img/vr-app-corregir-es-claro.png)

Si la fecha o las horas quedaron mal (llegó antes de abrir la app, se olvidó de marcar la salida, el teléfono tenía otra hora), en la tarjeta de la visita pulsar **Corregir horas**:

1. La hoja llega **llena** con lo registrado: **Fecha de la visita** (con el ícono de calendario; tocar el campo vacío abre el calendario), **Hora de llegada** y **Hora de salida** (con el ícono de reloj; también se escriben como HH:MM). Si la visita sigue abierta, la salida llega vacía: déjela vacía si todavía está en el cliente.
2. Cambiar solo lo que haga falta y pulsar **Guardar horas**. La app dice «Horas de la visita corregidas.» y la visita queda **Ajustada a mano** (el antes y el después quedan en la bitácora).

Reglas: la salida no puede ser antes de la llegada, ninguna puede ser futura y una visita dura a lo sumo **24 horas**. En una jornada con rastreo (Persígueme o Solo llegadas) la llegada tiene que caer dentro de la jornada; en una visita **sin rastreo** se puede cambiar el día (pasa a la jornada «Sin rastreo» de ese día). Solo se corrigen las visitas **propias**. Endpoint: `PATCH api/v1/sales-field/visits/{visitId}` (`{arrivedAtUtc?, leftAtUtc?}`).

**El pedido ligado a la visita:** el pedido que el vendedor toma durante una visita queda **ligado a ella**. Si la app no dice cuál, al solicitar el pedido se liga solo a la visita a **ese cliente** de ese día que ya había empezado (primero la que sigue abierta; si no, la más reciente). Un pedido por teléfono o de la oficina, sin visita, queda sin visita. Así el informe cuenta las **visitas con venta y sin venta** y la duración por pedido.

## 4. En la web: el informe «Ruta del vendedor»

**Dónde:** menú **Análisis → Análisis de ventas**, pestaña **Ruta del vendedor** (enlace directo `?tab=field`). Es de solo lectura.

![La pestaña «Ruta del vendedor»](frontend/img/l256-web-es-claro.png)

### 4.1 Filtros y botones

| Filtro o botón | Qué hace |
|---|---|
| **Período** | Por omisión, los últimos 7 días. Puede ser de hasta 366 días. «Escoja las dos fechas del período.» si falta una; «La fecha «desde» no puede ser posterior a «hasta».» si están al revés |
| **Vendedor** | «Todos los vendedores» o uno (salen los que tuvieron jornadas en el último año) |
| **Ruta de venta** | «Todas las rutas» o una ruta de venta |
| **Limpiar** | Vuelve al período de los últimos 7 días y a «todos» |
| **Exportar a Excel** | Un archivo «Ruta del vendedor {desde} a {hasta}» con tres hojas: «Jornadas», «Visitas del período» y «Cobertura» |
| **Imprimir** | Imprime la pestaña con el título «Ruta del vendedor» y el período |

### 4.2 Totales del período

Una fila de tarjetas con: **Jornadas**, **Vendedores**, **Visitas**, **Clientes distintos** (un cliente visitado en dos jornadas cuenta una vez), **Ubicaciones de clientes actualizadas**, **Km recorridos**, **Tiempo en campo**, **Tiempo en visitas**, **Tiempo de traslado**, **Órdenes de venta** y **Total vendido**.

### 4.3 Tabla «Jornadas»

Una fila por jornada que el vendedor abrió. Tocar una fila (o la flecha) abre su detalle.

| Columna | Qué dice |
|---|---|
| Fecha | El día de la compañía en que empezó la jornada |
| Vendedor | Quién la abrió |
| Ruta | La ruta de venta del vendedor |
| Modo | «Persígueme», «Solo llegadas» o «Sin rastreo» (la jornada del día con las visitas registradas sin GPS ni jornada abierta) |
| Inicio | Hora en que se abrió |
| Fin | Hora en que se terminó, o **Abierta** si sigue abierta |
| Visitas | Cuántas visitas tiene |
| Clientes | Clientes distintos visitados |
| Ubicaciones actualizadas | En cuántas visitas se actualizó la ubicación del cliente |
| Km | Kilómetros recorridos (con «aprox.» cuando no hay camino registrado) |
| En campo | Minutos desde el inicio hasta el fin de la jornada |
| En visitas | Suma de lo que duró cada visita (con la marca «estimada» si alguna salida no se marcó) |
| Traslado | Lo que queda: minutos en campo menos minutos en visitas |
| Órdenes | Cuántas órdenes de venta capturó el vendedor ese día |
| Total vendido | El total de esas órdenes |

**La tabla se acomoda al ancho de la pantalla (Lote 278, 2026-12-30).** Con todas sus columnas la tabla pide unos 1,320 px y en una laptop se salía de la pantalla. Ahora tiene tres formas, según el ancho del panel:

| Forma | Cuándo | Qué se ve |
|---|---|---|
| **Completa** | Panel de 1,400 px o más | Todas las columnas de arriba |
| **Compacta** | Panel de 860 a 1,399 px (una laptop) | La hora de inicio y de fin van **bajo la fecha** y la ruta **bajo el vendedor**. **Clientes**, **Ubicaciones actualizadas** y **Traslado** no salen en la tabla: se ven al abrir la jornada |
| **Tarjetas** | Panel de menos de 860 px (celular) | Una tarjeta por jornada, con todos los datos |

- **Exportar** lleva siempre todas las columnas, en cualquiera de las tres formas.
- La tabla de **visitas** del detalle de la jornada (sección 4.4) hace lo mismo: en la forma compacta, la cadena y la ruta van bajo el cliente, el origen de la duración bajo la duración, los minutos desde la anterior bajo los kilómetros y los números de orden bajo la cuenta de órdenes.

### 4.4 Detalle de una jornada

![El detalle de una jornada, con el mapa y las visitas](frontend/img/l256-web-detalle.png)

- **Resumen:** modo, ruta, inicio, fin (con «La cerró el vendedor» o «Se cerró sola»), visitas y clientes, ubicaciones actualizadas, km, minutos en campo, en visitas y de traslado, y las órdenes del día.
- **Mapa:** el camino recorrido (línea) y las visitas numeradas en orden de llegada. Si el camino tiene más de 1,500 puntos, el mapa muestra una selección («El mapa muestra N de los M puntos del camino.»). Una jornada «Solo llegadas» no tiene camino («Jornada «Solo llegadas»: no se registra el camino, solo la ubicación de cada visita.»); una de Persígueme sin puntos dice «Esta jornada no tiene puntos del camino: la app no los mandó o ya se borraron (se guardan 60 días).»
- **Visitas sin rastreo:** no tienen ubicación, así que **no salen en el mapa**; se listan en la tabla con **Sin rastreo** en la columna Origen, sin distancia ni km, y su **duración solo aparece si se marcó la salida** (nunca se estima). Debajo del mapa: «Visitas sin rastreo que no salen en el mapa: N.» Una jornada «Sin rastreo» no muestra mapa: «Jornada «Sin rastreo»: las visitas se registraron sin GPS; no hay camino ni ubicaciones que pintar.»

![Una jornada «Sin rastreo» en el informe](frontend/img/l5sr-web-sin-rastreo-es-claro.png)

- **Visitas:** una fila por visita.

| Columna | Qué dice |
|---|---|
| # | El orden de llegada |
| Cliente | Código y nombre |
| Cadena | La cadena del cliente, si tiene |
| Ruta del cliente | La ruta de venta del cliente |
| Llegada | Hora de llegada |
| Salida | Hora de salida (con «estimada» si el vendedor no la marcó) |
| Duración | Minutos entre llegada y salida |
| Distancia a la ubicación anterior | A cuántos metros de la ubicación que tenía el cliente estaba el vendedor al llegar; «-» si el cliente no tenía ubicación |
| Origen | «Manual» (el vendedor pulsó «Llegué a un cliente»), «Sugerida» (la app la sugirió y el vendedor dijo Sí) o «Sin rastreo» (registrada sin GPS) |
| Ubicación actualizada | «Sí» si la visita cambió la ubicación del cliente (las manuales), «No» si no (las sugeridas) |
| Km desde la anterior | Kilómetros desde la visita anterior (o desde el inicio) |
| Min desde la anterior | Minutos desde la visita anterior |
| Órdenes | Órdenes del vendedor a ese cliente ese día |
| Total | El total de esas órdenes |
| Nota | La nota de la visita, si tiene |

### 4.5 Cobertura de clientes

![La cobertura de clientes](frontend/img/l256-web-cobertura.png)

Por cada vendedor, cuántos clientes **tiene asignados** (por su representante de ventas: el cliente con ese representante) y cuántos de ellos **visitó** en el período, cuántos **faltan** y el porcentaje de **cobertura**; «Otros clientes visitados» son visitas a clientes que no son de su cartera. Abajo, **Clientes sin visita** lista los asignados que no visitó, con su **última visita** (los nunca visitados primero) y si tienen **ubicación conocida**. La cobertura **no se filtra por ruta**. Si nadie tiene clientes asignados ni visitas: «Ningún vendedor tiene clientes asignados ni visitas en el período.»

### 4.6 Duración, pedidos y visitas con y sin venta

En las tarjetas del período: **Promedio por visita**, **Visitas con venta** y **Visitas sin venta** (además de «Tiempo en visitas», que es el tiempo en los clientes). En la tabla «Jornadas»: **Promedio por visita**, **Con venta** y **Sin venta**. En el detalle de la jornada, cada visita trae su **Duración**, el **Origen de la duración** (Medida, Estimada o Ajustada a mano, con su explicación al pasar el cursor), las **Órdenes** («Sin venta» si no hubo) y los **Pedidos** (sus números). El Excel lleva lo mismo: en «Jornadas» las columnas «Visitas con venta», «Visitas sin venta» y «Min promedio por visita»; en «Visitas del período», «Origen de la duración» y «Pedidos».

![Detalle de una jornada con la duración, su origen y los pedidos de cada visita](frontend/img/vr-duracion-es-claro.png)

### 4.7 Frecuencia de compra

**Dónde:** **Análisis → Análisis de ventas**, pestaña **Frecuencia de compra** (`?tab=frequency`; la ventana en `?months=`). Permiso `sales.analysis.view` (o `.manage`) y el módulo de órdenes de venta.

Para cada cliente activo con alguna compra: **Compras** en la ventana, **Promedio entre compras** («Cada N días»; **Sin datos suficientes** si compró en menos de dos días distintos de la ventana), **Última compra** (de cualquier fecha), **Días desde la última compra** (con **Ya le toca** si lleva más días sin comprar que su promedio), **Total comprado (sin IVU)** y **De dónde salen** (Teikem o «N en Teikem · M del historial»). Arriba, la **Ventana** (3, 6 o 12 meses; 6 por omisión) y la **Ruta**; el buscador filtra por código o nombre; las tarjetas suman los clientes, los que tienen promedio, a los que **ya les toca comprar** y el total. Los que llevan más días sin comprar salen primero. La tabla se exporta (CSV, PDF y Excel). Quien no tiene `sales.viewall` solo ve sus clientes (asignados a su representante o con pedidos suyos) y la pantalla lo avisa.

![La pestaña «Frecuencia de compra»](frontend/img/vr-frecuencia-es-claro.png)

**En la ficha del cliente** (Catálogo → Clientes) sale el panel **Frecuencia de compra**, solo informativo, con el mismo selector de 3, 6 o 12 meses. Lo ve quien tiene `sales.view` o el Análisis de ventas. Endpoints: `GET api/v1/clients/{id}/purchase-frequency?months=3|6|12`, `POST api/v1/sales-analysis/purchase-frequency` (varios clientes: `{clientIds, months}`) y `GET api/v1/sales-analysis/purchase-frequency?months=&salesRouteId=` (el listado).

![El panel «Frecuencia de compra» en la ficha del cliente](frontend/img/vr-frecuencia-ficha-es-claro.png)

## 5. Definiciones: cómo se calcula cada número

### 5.1 Kilómetros

- **Con camino registrado (Persígueme):** se suman los tramos entre puntos. Un tramo que exigiría más de 150 km/h se toma por un salto del GPS y **no se cuenta**.
- **Sin camino (Solo llegadas, o una jornada sin puntos):** los kilómetros son **aproximados**: la línea recta entre el punto de inicio, cada visita (en orden) y el punto de cierre. Sale con la marca «aprox.» y, al pasar el cursor, «Sin camino registrado: kilómetros en línea recta entre el inicio, las visitas y el cierre.» Con menos de dos puntos conocidos no hay km («-»).

### 5.2 Minutos

- **En campo:** del inicio al fin de la jornada (si sigue abierta, hasta ahora).
- **En visitas:** la suma de lo que duró cada visita (de la llegada a la salida), sin pasar de los minutos en campo.
- **Traslado:** minutos en campo menos minutos en visitas.

### 5.3 Órdenes del vendedor ese día

Son las **órdenes de venta que esa persona capturó** (la persona que figura como quien solicitó la orden) y que quedaron solicitadas **el mismo día de la compañía** de la jornada. **No cuentan** los borradores ni las canceladas. El total es subtotal + impuesto + envío + impuesto del envío. Si el vendedor tuvo dos jornadas ese día, cada orden cuenta **una sola vez**, en la jornada que ya había empezado a la hora de la orden. En el detalle, cada orden va a la visita a **ese cliente** que ya había empezado. Es una referencia para la gerencia: no prueba que la orden se hiciera en esa visita.

### 5.4 Duración «estimada»

Si el vendedor no marca la salida, el sistema la **estima**:

- **Con camino (Persígueme):** el último punto seguido, después de la llegada, que estaba a 150 metros o menos del punto de la visita; si el primer punto ya está lejos, la hora de ese punto.
- **Sin camino:** la hora de llegada de la siguiente visita o, si no hay, el cierre de la jornada.
- Nunca antes de la llegada ni después de la siguiente llegada o del cierre. Si no hay con qué estimar, la visita queda sin salida ni duración.

En el informe aparece la marca **estimada** (en Excel, «Salida estimada» y «Con salidas estimadas»).

### 5.5 Origen de la duración

Una sola regla para la app, el informe y el Excel: **Medida** = hay salida marcada y las horas no se corrigieron; **Ajustada a mano** = el vendedor corrigió las horas y la visita tiene salida; **Estimada** = sin salida marcada, con la regla de 5.4 (si corrigió solo la llegada y la salida se sigue estimando, sale «Estimada»). La llegada la marca el vendedor («Llegué a un cliente») o la sugiere la app al detectar una parada de 3 minutos dentro de 50 metros cerca de un cliente con ubicación (a 75 metros) y el vendedor dice Sí. La duración no se guarda: se calcula siempre al consultar.

### 5.6 Frecuencia de compra: qué cuenta

- **Órdenes de Teikem:** las solicitadas (Solicitada, Parcial o Despachada; no los borradores ni las canceladas), por el día en que se solicitaron. Una **adición** (orden complementaria de una modificación) suma al total pero no es otra compra. Monto: subtotal + envío, sin IVU.
- **Historial importado de QuickBooks** (el del Análisis de ventas): cada documento de venta (fecha y número; no las notas de crédito) con monto positivo es una compra. Para no contar dos veces lo mismo, el historial cuenta **solo antes** de la fecha de corte del análisis y nunca desde el **primer pedido en Teikem** de ese cliente (lo que llegue primero).
- **Ventana:** los últimos 3, 6 o 12 meses con hoy incluido. **Promedio entre compras** = días entre la primera y la última compra de la ventana dividido entre las compras menos una, contando **días distintos** (dos pedidos el mismo día son un día). **Días desde la última compra** = de la última compra de cualquier fecha a hoy.
- **Qué ve cada quien:** la frecuencia es un dato **del cliente**: por cliente y por lote cuenta todas sus órdenes, de cualquier vendedor, para quien tenga `sales.view` o el Análisis de ventas (no muestra las órdenes ajenas, solo los totales). El listado de Análisis de ventas respeta `sales.viewall`.

## 6. Mensajes de error y avisos

Los mensajes del servidor salen en el idioma de la pantalla (en inglés se traducen). Cada línea trae el mensaje exacto en español y su código HTTP.

### 6.1 Para el vendedor (app y `api/v1/sales-field`)

| Mensaje | Código HTTP | Cuándo |
|---|---|---|
| `El modo de la jornada debe ser TRACK (persígueme) o CHECKIN (solo llegadas).` | 400 | Al abrir la jornada con un modo que no es ninguno de los dos |
| `La ubicación no es válida: la latitud va de -90 a 90 y la longitud de -180 a 180.` | 400 | Coordenadas fuera de rango, no numéricas o (0, 0) |
| `La ubicación es obligatoria (latitud y longitud).` | 400 | Falta la latitud o la longitud (en la visita, o una sola de las dos al abrir o cerrar) |
| `Máximo 200 puntos por envío.` | 400 | Un lote de puntos con más de 200 |
| `El origen de la visita debe ser MANUAL o SUGGESTED.` | 400 | Origen de visita distinto de los dos |
| `La nota de la visita admite hasta 500 caracteres.` | 400 | Nota de más de 500 caracteres |
| `Escoge el cliente de la visita.` | 400 | La visita llega sin cliente |
| `La hora de llegada no puede ser futura.` | 400 | Hora de llegada más de 5 minutos adelantada (reloj del teléfono mal puesto) |
| `La hora de llegada debe caer dentro de la jornada.` | 400 | Llegada antes del inicio o después del cierre de la jornada |
| `La hora de llegada de una visita sin rastreo puede ser de hasta 24 horas atrás.` | 400 | «Registrar visita» (sin GPS) con una llegada de hace más de 24 horas |
| `La hora de salida no puede ser anterior a la llegada.` | 400 | Salida marcada antes de la llegada |
| `La hora de salida no puede ser futura.` | 400 | Hora de salida más de 5 minutos adelantada |
| `La jornada ya está cerrada.` | 409 | Registrar una llegada «ahora» en una jornada ya terminada |
| `La jornada se cerró hace más de 24 horas: ya no recibe puntos ni visitas.` | 409 | Subir puntos, visitas o salidas a una jornada cerrada hace más de 24 horas |
| `Ya se marcó la salida de esta visita.` | 409 | Marcar la salida de una visita que ya tiene salida |
| `Ya tienes una jornada abierta. Vuelve a intentarlo.` | 409 | Dos aparatos abrieron jornada a la vez; basta repetir |
| `Jornada '…' no encontrada.` | 404 | La jornada no existe o no es de esa persona |
| `Visita '…' no encontrada.` | 404 | La visita no existe en esa jornada |
| `Cliente '…' no encontrado.` | 404 | El cliente de la visita no existe o está dado de baja |
| `Una visita puede durar a lo sumo 24 horas: revisa la fecha y las horas de llegada y salida.` | 400 | «Corregir horas» con más de 24 horas entre la llegada y la salida |
| `Indica la nueva hora de llegada o de salida de la visita.` | 400 | «Corregir horas» sin ninguna de las dos horas |
| `La visita indicada no es de este cliente o no es tuya.` | 400 | La app mandó con el pedido una visita de otro cliente o de otra persona |
| `No tiene permiso para esta acción.` | 403 | Falta el permiso `sales.fieldtrack` |
| `El módulo 'SALES_ORDERS' no está habilitado para esta compañía.` | 403 | La compañía no tiene el módulo de órdenes de venta (`module_disabled`) |

Los avisos propios de la app (no son del servidor): «Sin señal. Intente de nuevo cuando tenga conexión.», «No se pudo obtener su ubicación. Salga a un lugar abierto e intente de nuevo.», «Sin permiso de ubicación no se puede registrar la jornada. Actívelo en los ajustes del teléfono.», «La app no tiene permiso de ubicación: su camino no se está registrando.», «No tiene permiso para registrar la ruta de visitas en esta compañía.», «No se pudo registrar la visita. Regístrela con «Llegué a un cliente».» y «Sin aceptar el aviso de privacidad no se inicia la jornada.»

### 6.2 Para la gerencia (informe, `api/v1/sales-analysis/field/*`)

| Mensaje | Código HTTP | Cuándo |
|---|---|---|
| `La fecha «desde» no puede ser posterior a «hasta».` | 400 | Período con las fechas al revés |
| `El período del informe puede ser de hasta 366 días.` | 400 | Período de más de 366 días |
| `La ventana de la frecuencia de compra debe ser de 3, 6 o 12 meses.` | 400 | Frecuencia de compra con otra ventana |
| `Se pueden consultar hasta 500 clientes a la vez.` | 400 | Frecuencia de varios clientes con más de 500 |
| `Indica al menos un cliente.` | 400 | Frecuencia de varios clientes sin ninguno |
| `Jornada '…' no encontrada.` | 404 | El detalle de una jornada que no existe o es de otra compañía |
| `No tiene permiso para esta acción.` | 403 | Falta `sales.analysis.view` (o `sales.analysis.manage`) |
| `El módulo 'SALES_ORDERS' no está habilitado para esta compañía.` | 403 | La compañía no tiene el módulo (`module_disabled`) |

## 7. Casos frecuentes

- **No sale «Ruta de visitas» en el Inicio de la app:** falta `sales.fieldtrack` (o `mobile.use`), o la compañía no tiene el módulo de órdenes de venta. Pedir el permiso al administrador.
- **No sale la pestaña «Ruta del vendedor» en la web:** falta `sales.analysis.view`.
- **La jornada del vendedor sale «Abierta» de ayer:** olvidó terminarla. Se cierra al terminarla, al abrir otra o al cerrar sesión en la app.
- **El informe no tiene camino aunque era Persígueme:** el teléfono no dio el permiso «todo el tiempo» y la app estuvo cerrada, o no hubo señal y los puntos se subirán al abrir la app, o ya pasaron 60 días.
- **Un cliente aparece en un lugar raro del mapa:** su ubicación se actualiza en cada llegada manual; si el vendedor registró la llegada lejos del local, la ubicación quedó ahí. La anterior está guardada en la visita.
- **La suma de órdenes no cuadra con Ventas:** el informe cuenta las que el vendedor capturó ese día, sin borradores ni canceladas; ver 5.3.

## 8. Lo que no hace

- **No hay seguimiento fuera de la jornada.** Sin jornada abierta no se guarda ninguna ubicación.
- **No hay borrado de visitas** desde la pantalla (hoy lo hace el equipo técnico). Las horas sí se corrigen (3.11).
- **No muestra a los clientes ni al portal** nada de esto: es solo del personal.
- **iPhone en segundo plano:** el registro con la pantalla apagada en iPhone está pendiente; la configuración del lote es la de Android.
- **El informe es uno inventado y detallado:** el informe real que usa la gerencia se sincronizará cuando se reciba (pendiente).
- **No manda correos ni avisos:** la jornada no genera ningún correo.
