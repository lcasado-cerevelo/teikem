# Mensajes bilingües — cierre del plan (fases F1 a F8)

Fecha: 2026-12-03. Plan: [plan-mensajes-bilingues.md](plan-mensajes-bilingues.md). Con la F8 las ocho fases del plan están construidas en el árbol de trabajo. Este resumen lo escribió el agente de la pieza de documentación de la F8: toma de los documentos de decisiones y de los capítulos del manual lo que ellos dicen, y **de la F8 solo lo que corrió** (ver [mensajes-f8-decisiones.md](mensajes-f8-decisiones.md), «Cómo se prueba»). No volví a correr las pruebas de las fases F1 a F7; su resultado es el que cada documento de decisiones informa.

## La idea del plan, en una línea

Cada texto que el sistema escribe sale **en el idioma de quien lo va a leer**: si lo lee quien hace la petición, el idioma de su pantalla; si lo lee otra persona o nadie está conectado, el idioma guardado del destinatario y, si no hay, el de la compañía (regla «¿quién va a leer esto?», plan 6.4). Lo ya guardado en español no se migra: se traduce al mostrarlo cuando el sistema lo conoce y, si no, se ve tal cual (plan 6.5).

## Las ocho fases

| Fase | Qué hace | Capítulo del manual | Decisiones |
|---|---|---|---|
| F1 | **Traductor de errores del servidor:** todo error del API (`title` y los mensajes de `errors`) sale en el idioma de la pantalla; español por omisión; sin traducción cae al español. Pruebas de cobertura que exigen la versión en inglés de cada mensaje nuevo | [59](manual/59-idioma-de-los-mensajes.md) | [mensajes-f1-decisiones.md](mensajes-f1-decisiones.md) |
| F2 y F2b | **Idioma preferido guardado** por usuario, chofer y portal (`PUT /api/v1/me/language`, `preferredLang`), nadie se queda sin idioma, selector en las cuatro apps; **seis correos de autenticación** y resumen al cliente en el idioma de quien los lee. En pantalla manda siempre lo elegido en ese navegador o aparato | [60](manual/60-idioma-preferido.md) | [mensajes-f2-decisiones.md](mensajes-f2-decisiones.md) |
| F3 | **Informes programados, CSV, resultados de jobs y motivos de omisión de avisos** en el idioma de quien los lee; los CSV que baja una persona, en el de su pantalla | [61](manual/61-informes-csv-y-resultados-bilingues.md) | [mensajes-f3-decisiones.md](mensajes-f3-decisiones.md) |
| F4 | **Avisos al chofer, comentarios del historial de estatus y resultados de importación:** se guardan en español y se traducen al mostrar | [62](manual/62-avisos-al-chofer-historial-e-importaciones-bilingues.md) | [mensajes-f4-decisiones.md](mensajes-f4-decisiones.md) |
| F5 | **Nombres que siembra la plataforma:** informes, indicadores, gráficos, roles de plantilla y la plantilla «Formato estándar», en el idioma de la pantalla | [63](manual/63-nombres-de-sistema-bilingues.md) | [mensajes-f5-decisiones.md](mensajes-f5-decisiones.md) |
| F6 | **Anuncios** con versión en inglés opcional; cada persona recibe el aviso en su idioma guardado (columnas nuevas en `Diseño/logistica-db-update.sql`) | [64](manual/64-anuncios-bilingues.md) | [mensajes-f6-decisiones.md](mensajes-f6-decisiones.md) |
| F7 | **Kemi y la FAQ completos en inglés:** cuatro índices (personal y portal, español e inglés); compuerta `npm run check:parity` del manual | [65](manual/65-kemi-y-faq-en-ingles.md) | [mensajes-f7-decisiones.md](mensajes-f7-decisiones.md) |
| F8 | **Paridad es/en del frontend:** pruebas de paridad y de literales en las cuatro apps, barrido en inglés con Playwright, huecos corregidos | [66](manual/66-paridad-de-idiomas-del-frontend.md) | [mensajes-f8-decisiones.md](mensajes-f8-decisiones.md) |

Cada capítulo tiene su versión en `docs/manual/en`, y las preguntas de cada fase están en `docs/manual/faq.md` y `docs/manual/en/faq.md`.

## Lo que se vigila para que no se vuelva a romper

- **Servidor:** `MessageCoverageTests` exige la versión en inglés de cada mensaje de excepción nuevo (F1); cada pieza crea su propio archivo `Localization/en/<tema>.json`.
- **Pantallas:** paridad es/en y escáner de literales en cada app (F8); viñeta en `CLAUDE.md` («Frontend web»).
- **Manual y Kemi:** `npm run check:parity` (dentro de `npm run check`) y `helpIndexBuild.test.ts` (F7).

## Qué quedó fuera a propósito

- **El Lote E del paquete** (formato de paquete con `{client}` obligatorio y reintento por número repetido; plan, sección 2-4 y 6.8): **lo hace otra sesión**. Sus mensajes nuevos deben nacer bilingües (decisión del plan).
- **Los encabezados que define el usuario** (`ExportColumn.Header`, `OutputColumn.Header`): contrato con terceros; no se tocan (plan 6.3).
- **Contenido que escribe una persona** (nombres de reglas, informes propios, campos, mensajes internos, avisos manuales al chofer): se queda en el idioma en que se escribió.
- **Lo ya guardado en español** (`DriverNotice`, `NotificationLog.Message`, comentarios de historial, resultados de importación): no se migró.
- **Un tercer idioma:** hoy son español e inglés; agregar uno toca los diccionarios de las cuatro apps, el traductor del servidor, los correos y los índices de Kemi.
- **Pendientes anotados en las decisiones de cada fase:** por ejemplo, en la F7, nueve preguntas de la FAQ en inglés que Kemi no reconoce por una glosa tras las negritas y un detalle técnico del API que el portal en inglés muestra al cliente (el mismo que ya salía en español); en la F8, lo que no se corrió (recorridos de Playwright, `npm run check` completo, pruebas de .NET).

## Verificación al integrar (2026-12-03)

- Corrido al integrar la F8: `npm run check` de `web-app` (pasa, con build), `tsc` y jest de `app-cliente` (317) y `app-almacen` (837), `tsc` y `npm test` de `app-movil` (incluye `test:i18n`), y `dotnet test Teikem.sln` (7309 pasan, 0 fallan; incluye `MessageCoverageTests` y el cambio de `TripIssueBuilder.cs`, avisos de la ruta traducidos con `IMessageLocalizer`).
- No corrido en esta integración: los recorridos de Playwright de la F8 (las doce capturas `f8-barrido-*` salen de su corrida anterior), el CI de GitHub Actions y los emuladores de las apps móviles (los prueba Luis).
