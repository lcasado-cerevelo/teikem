# Plan: mensajes del servidor en el idioma de la pantalla (traductor de mensajes)

> Escrito el 2026-12-02 por pedido de Luis, para entregarlo a una sesión en la nube. Aplica la regla del dueño: **todo lo que el servidor le dice al usuario sale en el idioma en que está viendo la aplicación en ese momento; nunca se mezclan idiomas.** Español por omisión, inglés con `Accept-Language: en`.
> Las reglas del repo (CLAUDE.md) aplican: rama única (master, sin ramas ni PR), SQL congelado, sin Brevo, manual y FAQ del lote.

## 1. El problema (verificado leyendo el código)

- La web manda el idioma activo en `Accept-Language` en cada petición (`web-app/src/kernel/api/client.ts`), y el servidor ya lo guarda en `TenantContext.Lang` (`TenantContextMiddleware.ResolveLang`: `X-Lang`, `?lang=` o `Accept-Language`).
- **Pero el servidor no lo usa para los errores.** `ExceptionHandlingMiddleware.ProblemBody` responde `title = ex.Message`, y ese texto es una frase en español escrita en el código (`src/Teikem.Api/Middleware/TenantContextMiddleware.cs`, método `ProblemBody`; excepciones en `src/Teikem.Infrastructure/Abstractions/Exceptions.cs`).
- Tamaño: **3,343** `throw new (Validation|NotFound|Conflict|StatusRule|Forbidden)Exception(` en **264 archivos**, más unas **747** constantes `…Message` (clases `*Rules`, `…TakenMessage`, etc.) que se usan con `string.Format`.
- También salen en español: los mensajes por campo (`ValidationException.Errors`), `"Datos inválidos."`, `"No tiene permiso para esta acción."`, `"No autenticado."`, `"El módulo '…' no está habilitado…"`, `"Esta acción requiere reautenticación reciente (AAL2)."`, `NotFoundException` (`"{what} no encontrado."` con género), el 413/500/409-interbloqueo del propio middleware (`DeadlockRules.MessageFor`), y los de `IdempotencyMiddleware`.

## 2. Decisiones ya tomadas por Luis

1. **Se construye un traductor de mensajes** (`IMessageLocalizer`) que el middleware llama al armar la respuesta de error. Idioma = `TenantContext.Lang`.
2. **El texto en español del código es la llave** del diccionario (`messages.en.json`). **No se reescriben los 3,343 sitios.** Sin traducción disponible se devuelve el español (comportamiento de hoy), pero una prueba lo marca como pendiente (ver 5).
3. La traducción de los ~3,000 mensajes se reparte por módulo entre agentes; se revisa una muestra por módulo y se le entrega a Luis la lista de los dudosos.
4. **El lote E (formato de paquete con `{client}` obligatorio, reintento por número repetido) se hace DESPUÉS de este trabajo.** Luis avisa cuándo retomarlo. Sus mensajes nuevos nacen bilingües.
5. Contenido que **escribe el usuario** (plantillas de avisos, mensajes, anuncios) no se traduce; se queda en el idioma en que se escribió. Ver sección 6 para la propuesta de guardarlo en es+en.

## 3. Diseño

### 3.1 Piezas
- `IMessageLocalizer` (Infrastructure/Abstractions): `string Localize(string message, string lang)`.
- Diccionario: `src/Teikem.Infrastructure/Localization/messages.en.json` (recurso incrustado). Formato `{ "plantilla en español con {0}": "plantilla en inglés con {0}" }`. Una sola fuente; el español es la llave.
- El middleware (`ProblemBody`, `ConcurrentEditBody`, el 413/500 y `IdempotencyMiddleware`) llama al traductor con `tenant.Lang`. Se traduce `title` y cada valor de `errors`.
- El campo `code` **no cambia nunca** (es el contrato con la web y las integraciones).

### 3.2 Cómo se casan los mensajes con valores adentro
Los mensajes casi nunca son frases fijas: `$"El cliente '{name}' no existe"`, `string.Format(PieceNumberTakenMessage, n)`. Hay dos mecanismos; **hacer primero un spike de media jornada para decidir** y documentarlo:

- **A (preferido): captura en la construcción.** Las excepciones reciben el mensaje por un `[InterpolatedStringHandler]` propio (`MessageHandler`) además del `string`. C# prefiere el handler cuando el argumento es una cadena interpolada, así que **los sitios `$"…{x}…"` no se tocan**: el handler guarda la plantilla `"El cliente '{0}' no existe"` y los valores `[x]`; el traductor busca la plantilla y formatea con los mismos valores. Verificar en el spike: que la resolución de sobrecargas elija el handler en los constructores de las 8 excepciones y en los `Errors` por campo.
- **B (respaldo, para `string.Format` y constantes):** el traductor tiene un segundo paso por **coincidencia inversa**: cada plantilla con `{0}` se convierte en una expresión regular (`^…(.+?)…$`) y, si el texto exacto no está en el diccionario, se prueba contra ellas; los valores capturados se insertan en la plantilla en inglés. Ordenar por especificidad (la más larga primero) y probar que no haya dos plantillas ambiguas.
- `NotFoundException(what, key, feminine)`: traducir `what` por separado (el diccionario trae las entidades: `"Cliente"→"Client"`) y la plantilla `"{0} '{1}' no encontrado."→"{0} '{1}' not found."`; el género se ignora en inglés.

### 3.3 Cosas a cuidar
- **Idempotencia:** `IdempotencyMiddleware` guarda la respuesta para repetirla. Hay que guardar el mensaje **en español + valores** (o la plantilla) y traducir al devolverlo, no guardar ya traducido; si no, un reintento en otro idioma devuelve el idioma del primer intento.
- **Mensajes de ASP.NET** (400 automático de validación de modelo, 404/405, 401/403 de las políticas `[RequirePermission]`, `[RequireModule]`, `[RequireAal2]`): pasar también por el traductor.
- **Mensajes dentro de datos, no errores** (resultado de importaciones, avisos de «simulación», textos de bitácora visibles): se inventarían en la sección 6; mismo traductor si son frases fijas.
- Sin traducción = español, nunca error ni vacío.

## 4. Orden de trabajo

1. **Spike** (3.2): decidir A, B o ambos; dejar una prueba que demuestre que `$"…{x}…"`, `string.Format(const, x)` y una frase fija salen en inglés con `Accept-Language: en`.
2. **Infraestructura:** `IMessageLocalizer`, carga del diccionario, middleware, idempotencia, mensajes de ASP.NET, `NotFoundException`.
3. **Cosecha automática** de todos los mensajes del código (herramienta de una sola vez, por ejemplo un script o prueba que recorra los `throw new …Exception(` y las constantes `…Message`) → `messages.es.todo.json` con la plantilla y el archivo/línea de origen.
4. **Traducción por módulo**, un agente por grupo de archivos (p. ej. Órdenes/Clientes, Almacén/Inventario, Compras, Ventas, Facturación/Contabilidad, Flota/Viajes/Choferes, Integraciones/API, Portales, Auth/Seguridad/Sistema). Glosario común (ver 4.1).
5. **Prueba de cobertura** (ver 5) en rojo con la lista de lo que falta; baja módulo por módulo.
6. **Revisión**: muestra de cada módulo + lista de dudosos para Luis.
7. **Manual + FAQ**: capítulo corto en `docs/manual/` (y su versión en inglés) que diga que los errores salen en el idioma de la pantalla, y la FAQ.

### 4.1 Glosario
Usar los nombres que ya tiene la interfaz en inglés (`web-app/src/kernel/i18n/en.json`) para los términos del negocio (Order, Consignee, Waybill, Pick Up, Claim, etc.). Luis tiene su interfaz en inglés: los nombres de menús y botones deben coincidir letra por letra con lo que ve en pantalla.

## 5. Pruebas
- `MessageLocalizationTests`: cada tipo de excepción, con `es` y con `en`; con interpolación, con `string.Format` y fija; con campo; idempotencia con cambio de idioma; sin traducción cae a español.
- **`MessageCoverageTests` (arquitectura):** recorre el código fuente (o el ensamblado, según lo que resulte del spike), extrae cada mensaje de excepción y cada constante `…Message`, y **falla si falta su versión en inglés**. Mientras dure la migración, la lista de faltantes se imprime por módulo para ver el avance; al terminar debe quedar en cero y una excepción nueva sin traducción rompe la compilación de pruebas (así no vuelve a pasar).
- Prueba de punta a punta con el API: con `Accept-Language: en`, provocar un error por módulo (400 de campo, 404, 409, 422, 403) y comprobar que no queda texto en español.
- Playwright (regla del dueño de pantallas): con la interfaz en inglés, provocar errores de formulario en 3–4 pantallas y MIRAR la captura.

## 6. Análisis de lo que además amerita traducción (correos, PDF, exportaciones, avisos)

_Pendiente de completar con el inventario del código (se agrega más abajo en este mismo archivo)._
