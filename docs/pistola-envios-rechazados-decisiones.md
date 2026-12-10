# Pistola: envíos rechazados (2026-12-10)

## Qué se cambió (commit 5601041, `app-almacen`)
- Al confirmar un recibo o recibir una parte, la pistola espera hasta 3 s la respuesta del servidor (`flushNow`). Si lo rechaza, vuelve a Inicio y muestra una alerta con el motivo exacto; sin señal queda pendiente como siempre. Un doble toque no duplica el envío.
- Sincronización → «Con error» guarda el motivo exacto (errores por campo, con `apiErrorMessage`), no solo «Datos inválidos.».
- Inicio muestra en rojo «Operaciones con error: N…», tocable hacia Sincronización.
- Manual: `docs/manual/09-app-almacen.md` (y `en/`), sección «Recibo rechazado por el servidor»; FAQ «Pistola: envíos rechazados».

## Cómo se probó
149 suites y 879 pruebas de `app-almacen` verdes (incluye `receiveRejectedScreen.test.tsx` y `outbox.test.ts`). **Sin captura visual** de la pantalla ni recorrido de Playwright/aparato real.

## Decisiones a revisar
- La espera de 3 s al confirmar: en red lenta el recibo queda pendiente y el rechazo solo se ve después en Inicio/Sincronización.
- Un envío rechazado no se corrige: se descarta y se vuelve a recibir (no se agregó «editar y reenviar»).
- Falta mirar la alerta y el aviso rojo de Inicio en un aparato real (regla de pantallas).
- Los mensajes en inglés del manual traducen el texto del servidor, que sale en español.
