# Kit del frontend Teikem — contrato para quien construye pantallas

Este archivo es lo único que un implementador de pantallas necesita leer del núcleo. Si algo no está aquí, no existe:
agrégalo en `src/kernel` con una prueba y anótalo aquí en la misma pieza.

## Reglas de oro
1. **Cliente generado.** Todo acceso al API pasa por `api` (`src/kernel/api/client.ts`, `openapi-fetch` sobre `schema.d.ts`
   generado con `npm run api:types`). Nunca `fetch` directo ni DTOs a mano. `api.GET('/api/v1/clients', { params: { query } })`.
2. **Lecturas con TanStack Query** (`useQuery` con clave `[ruta, params]`); **escrituras con `useMutation`** e invalidación de la
   clave de la lista. Hooks por módulo en `features/<modulo>/api.ts`.
3. **Errores del servidor**: `applyProblemDetails(error, form)` pone `errors` por campo en el formulario y devuelve `title` para el
   toast. `module_disabled` y `forbidden` los intercepta el shell (pantalla propia). 401 → el cliente refresca el token una vez y
   reintenta; si falla, vuelve al login.
4. **Permisos y módulos**: `<Can perm="orders.create">…</Can>`, `useCan('orders.create')`, `<ModuleGate module="CATALOG">…</ModuleGate>`.
   Los códigos son los del API (`/api/v1/me` → `permissions`, `enabledModules`). Sin permiso, la acción no se pinta.
5. **Textos**: `t('clients.title')` con claves en `src/kernel/i18n/es.json` y `en.json`. Sin texto suelto en JSX. Las etiquetas de
   catálogo vienen del API ya traducidas (`Accept-Language` lo pone el cliente).
6. **Responsive**: toda pantalla funciona a 360 px. `DataTable` pasa a tarjetas bajo 720 px. Nada genera scroll horizontal de página.
7. **Identificadores en inglés, textos y comentarios en español.** Un archivo por pantalla en `features/<modulo>/<Pantalla>.tsx`.

## Cliente del API (`src/kernel/api`)
- `api` (`client.ts`): cliente `openapi-fetch` tipado con `schema.d.ts`, base `VITE_API_URL` (vacío = mismo origen). Pone
  `Authorization: Bearer <access>` (salvo que la llamada traiga su propio `Authorization`) y `Accept-Language` con el idioma actual.
- `unwrap(api.GET(...))` → devuelve `data` o lanza `ApiError`. Úsalo en `queryFn`/`mutationFn`:
  `useQuery({ queryKey: ['/api/v1/clients', query], queryFn: () => unwrap(api.GET('/api/v1/clients', { params: { query } })) })`.
- `ApiError` (`problem.ts`): `{ status, code, title, errors, correlationId }` del ProblemDetails del API (`code`: `validation`,
  `not_found`, `conflict`, `status_rule`, `forbidden`, `module_disabled`, `aal2_required`, `unauthorized`, `internal`; si el
  API no manda `code` se deduce del estatus).
- `applyProblemDetails(error, form?)` → `{ title, code, errors }`. Con `form` (react-hook-form) hace `setError` por campo
  (nombres del servidor normalizados a camelCase: `$.Email` → `email`). Error de red → `code: 'network'`.
- Política automática (no la repitas en pantallas): 401 → un solo `POST /api/v1/auth/refresh` compartido por las peticiones que
  fallen a la vez, rota tokens y reintenta una vez; si el refresh falla → login. 403 `aal2_required` → modal de reautenticación y
  reintento una vez. Los 401 de `/auth/login`, `/auth/mfa/verify`, `/auth/refresh`, `/auth/logout`,
  `/auth/switch-tenant` no refrescan (son la respuesta del propio paso). En `/auth/reauth` solo se refresca el 401 del esquema
  (access token vencido: sin cuerpo ni `code`); el 401 del servicio ('Contraseña incorrecta.', con `code`) no.
- Lecturas con 403 `module_disabled`/`forbidden` → el shell navega a `/module-off` o `/forbidden`. Si una consulta secundaria no
  debe sacar al usuario de la pantalla: `useQuery({ ..., meta: { handleAccessDenied: false } })`. Las mutaciones no se interceptan.
- **Fechas del API**: el backend manda las marcas UTC sin zona (`"2026-09-27T14:00:00.123"`) y `new Date()` las leería como hora
  local. Léelas siempre con `parseApiDate(iso)` (`src/kernel/api/dates.ts`: sin zona = UTC, como la DSL) antes de formatear.
- **Hora de la compañía** (un solo punto para toda la web, espejo de `TenantClock`/`LocalDay`): `src/kernel/api/tenantZone.ts`.
  La zona es la de la compañía (`tenantTimeZone()`, de Región y formatos; sin ajustes, `TENANT_TIME_ZONE` = 'America/Puerto_Rico',
  que queda solo como el valor por defecto). `localDayOf(value)` → 'YYYY-MM-DD' del día LOCAL de un instante del API (un día
  de calendario 'YYYY-MM-DD' queda igual; no fecha → null), como `AnalyticsEngine.GroupKey`; `tenantToday()` ("hoy" local);
  `zonedInputFromUtc(iso)` / `utcFromZonedInput('YYYY-MM-DDTHH:mm')` para inputs `datetime-local` en hora de la compañía
  (también los usan las citas de muelle y los campos personalizados DATETIME). Todas aceptan una zona explícita al final.
  ```ts
  const day = localDayOf('2026-09-30T03:59:00')   // '2026-09-29' (23:59 en Puerto Rico)
  const today = tenantToday()                    // 'YYYY-MM-DD' de hoy en la zona de la compañía
  const input = zonedInputFromUtc(dto.fromUtc)   // '2026-09-30T00:00'
  ```

## Región y formatos de la compañía (`src/kernel/format`, lote F9)
Toda fecha, hora, número, dinero y teléfono que se pinta pasa por aquí (espejo de `money/fmtMoney/fmtDate/fmtDayMonth/fmtTime/
fmtDateLong/fmtPhone/todayISO` de la maqueta). Los valores salen de `GET /api/v1/tenant/settings` (los 13 campos de formato de
`dbo.Tenant`) y, mientras cargan o sin sesión, son los de Puerto Rico (`PR_FORMAT`: `America/Puerto_Rico`, USD `$` antes, 2
decimales, `MDY` con `/`, 12 h, domingo, `,` miles, `.` decimal, `+1`, `(###) ###-####`). **El idioma es por usuario y solo
decide los nombres de meses y días y el texto "a. m."/"AM"; la región decide el orden y el separador de la fecha, los
separadores de números, la hora de 12/24, la zona y la moneda.** Nunca `Intl.DateTimeFormat`/`toLocale…` sueltos en una pantalla.
- `FormatProvider` (`enabled`): lo monta `SessionProvider` (con sesión); deja los ajustes en un estado global (`store.ts`:
  `getFormatSettings`, `setFormatSettings`, `resetFormatSettings`, `subscribeFormat`, `tenantTimeZone`). Al guardar Ajustes →
  Región y formatos (o invalidar `catalogKeys.tenantSettings`) cambia ahí y **toda la app se vuelve a pintar sin recargar**:
  `useT()` y `useLang()` también se suscriben (la función `t` cambia de identidad, así que lo memorizado con `[t]` —columnas,
  esquemas— se recalcula). Algo memorizado SOLO con `[lang]` que formatee debe usar `useFormat()`.
- `useFormat()` → `{ settings, lang, number(n, opts?), money(n, opts?), date(v), dayMonth(v), time(v, { seconds? }), timeOfDay('HH:mm'),
  dateTime(v), dateLong(v, opts?), phone(v), phoneInput(v), normalizePhone(v), isValidPhone(v), phonePlaceholder(), today() }`;
  `useFormatSettings()` → `FormatSettings`.
  ```tsx
  const f = useFormat()
  <td>{f.date(r.createdAtUtc)}</td><td>{f.time(r.createdAtUtc)}</td><td className="mono">{f.money(r.total)}</td>
  ```
- Funciones puras (los ajustes son el ÚLTIMO parámetro y por defecto los vigentes; así se prueban sin React):
  | Función | Resultado (Puerto Rico) |
  |---|---|
  | `formatNumber(n, intlOpts?, s?)` | `61,023.125` (miles siempre, hasta 3 decimales solo si los tiene; acepta signo, compacto, decimales fijos) |
  | `formatMoney(n, lang?, { currency?, unitPrice?, signed?, decimals? }?, s?)` | `$1,234.50`, `-$12.00`, `+$5.00`; símbolo después: `1.234,50 €` (espacio duro); otra moneda con su símbolo corto |
  | `formatDate(v, s?)` | `10/02/2026` (`DMY` → `02/10/2026`, `YMD` → `2026/10/02`); un 'YYYY-MM-DD' no se corre; un instante, su día en la zona |
  | `formatDayMonth(v, s?)` | `10/02` (`DMY` → `02/10`) |
  | `formatTime(v, lang, { seconds? }?, s?)` / `formatTimeOfDay('14:05', lang, s?)` | `9:30 p. m.` / `9:30 PM` (24 h: `21:30`), en la zona |
  | `formatDateTime(v, lang, s?)` | `10/02/2026 9:30 PM` (un día sin hora → solo la fecha) |
  | `formatDateLong(v, lang, intlOpts?, s?)` / `formatDateLongTime(v, lang, s?)` | `viernes, 2 de octubre de 2026` / `2 de octubre de 2026, 9:30 p. m.` (nombres del idioma, zona de la compañía) |
  | `todayIso(now?, s?)`, `utcNowText(now?)` | "hoy" 'YYYY-MM-DD' en la zona (1:30 UTC del 3-oct = '2026-10-02') / `2026-10-03 01:30 UTC` |
  | `parseNumber(text, s?)`, `applySeparators(textEnUs, s?)`, `currencySymbol(code, s?)`, `withCurrencySymbol(body, sign, sym, s?)` | leer/escribir con los separadores y el símbolo de la compañía |
  | `formatPhone(v, s?)` / `formatPhoneInput(v, s?)` / `normalizePhone(v, s?)` / `isValidPhone(v, s?)` / `phonePlaceholder(s?)` | `(787) 555-0142` (con los dígitos exactos; si no, tal cual) / máscara mientras se escribe / solo dígitos para guardar / vacío o los dígitos de la máscara (con o sin `+1`) / `(000) 000-0000` |
- Ajustes: `FormatSettings`, `PR_FORMAT`, `US_FORMAT`, `DEFAULT_FORMAT`, `FORMAT_FIELDS` (los 13 de una región),
  `toFormatSettings(dto, fallback?)` (campo por campo; inválido → respaldo), `regionDefaults(code, formatOptions?)`,
  `isRegionCustom(s, region)` ("Personalizada"), `withSeparator(s, campo, valor)` (intercambio automático si los separadores
  chocan), `sameFormat`, `isKnownTimeZone`.
- Compatibilidad: `formatQuantity(n, lang)`/`formatMoney(n, lang)` de `kernel/i18n` y los `formatDate/formatDateTime(iso, lang)`
  de `lineRules.ts`, `account/format.ts` y las pantallas siguen con su firma y ya usan estos formatos (`lang` solo pone "a. m.").
  `numberLocale(lang)` queda solo para nombres de meses; no lo use para números. Los PDF/Excel (`exportTable`, `reportPdf`,
  `exportGrouped`) formatean y leen números y fechas con los ajustes de la compañía; el nombre del archivo lleva el día de la
  compañía.
- **Textos de precios que el servidor genera en español** (`features/sales/priceText.ts`, claves `pricing.*`): el servidor sigue mandando `message` / `name` /
  `validityText` como respaldo, pero también datos (código, `sku`, `price`/`otherPrice`, dueño y fechas ISO). `priceNoticeText`/`usePriceNoticeText()` (aviso de precio),
  `priceListWarningText` (aviso de lista), `dedicatedListName` («Precio especial — dueño (vigencia)» de una lista dedicada) y `offerValidityText` los arman con
  `t(...)` y `useFormat()`; si falta algún dato devuelven el texto del servidor. Un texto generado por el servidor nuevo debe seguir este patrón.
- `createApiClient({ baseUrl, fetch })` solo para pruebas (cliente con la misma política sobre un `fetch` simulado).

## Idioma en formularios (`src/kernel/ui/LangChoice.tsx`, F2b)
Nadie se queda sin idioma. `LangChoice` (selector Español/English) y `useLangChoice(defaultLang)` → `{ value, request, setChosen, reset }`:
`value` es lo que se ve (lo elegido o el de por omisión: el de la compañía, `useTenantSettings().data.defaultLangCode`, o el del cliente) y
`request` es `null` mientras nadie lo toque. Los formularios de alta (usuario, chofer, invitación al portal) mandan `preferredLang` solo si
`request` no es null; el servidor pone el de la compañía (o el del cliente). `asLangCode(v)` normaliza a 'es' | 'en' | null. «Idioma de los
avisos» del cliente (`Client.NoticeLang`) se guarda al elegir con el PATCH del perfil, con `clients.update`.

## Marca de la compañía: colores y logos (`src/kernel/ui`, lotes F8a/F9/19)
- **Colores** (`brandTheme.ts`, `brandPreview.ts`, `TenantBrand`): `Tenant.BrandingJson` (`{ preset, useCustom, custom: { flow, money,
  neutral } }`) sobrescribe las variables de `tokens.css` en `<html>`. Lógica pura: `BRAND_PRESETS` (13), `brandChecks`,
  `parseBranding`, `serializeBranding` (solo las tres claves: el servidor rechaza campos desconocidos) y `validateBrandingJson(json)`,
  espejo de `BrandingRules` (C#) con los mismos mensajes. **La paridad con el servidor se asegura con `tests/shared/brand-vectors.json`**
  (lo leen `brandVectors.test.ts` y `BrandingRulesTests`): si cambia un número o un mensaje, cambia en las dos implementaciones y se
  regenera ese archivo. Los colores de estado no se personalizan.
- **Logos** (`brandLogos.ts`, `brandLogosApi.ts`): cuatro ranuras `LOGO_SLOTS` (`lockup`, `lockup-inverted`, `mark`, `mark-inverted`;
  las `-inverted` son para fondo oscuro), SVG/PNG/JPG/WebP hasta `LOGO_MAX_BYTES` (512 KB). `GET /tenant/brand/logos` (lista) y
  `.../{slot}` (archivo; exige sesión, así que no va directo en `<img src>`): `TenantBrand` baja cada archivo con el token y deja una
  URL de objeto por ranura en un almacén (`setCompanyLogos`/`useCompanyLogos`). `BrandLockup` y `BrandMark` lo usan solos
  (`pickLogoUrl(urls, 'lockup'|'mark', theme)`: la variante del tema o, si falta, la otra; sin ninguna, el logo de Teikem). Escritura
  (`admin.tenant`): `useUploadBrandLogo()` (multipart, campo `file`) y `useRemoveBrandLogo()` en `features/system/tenantSettingsApi.ts`;
  los 400/413/415 llegan como `ApiError` y la pestaña Marca los muestra junto a la ranura (`problemText`). En pruebas con jsdom,
  `FormData` con archivos no se puede enviar por el `Request` de Node: sustitúyalo con `vi.stubGlobal('FormData', …)` (ver
  `TenantSettingsPage.test.tsx`).

## Shell (`src/app`)
- `AppShell`: barra lateral con los 7 grupos de la maqueta (`NAV_GROUPS` en `navigation.ts`, en este orden: `ops` Operación,
  `warehouse` Almacén, `money` Contabilidad, `catalog` Catálogo, `analytics` Análisis, `system` Sistema, `portal` Portal de
  clientes), filtrada por módulos y permisos con `visibleNav(routes, permissions, modules)` (lógica pura en
  `navigation.ts`; un grupo sin entradas visibles no se pinta), colapsable en escritorio y
  cajón bajo 900 px; cabecera: compañía (selector si hay más de una membresía ACTIVE/PLATFORM: `switchableMemberships` en
  `app/memberships.ts`), "Buscar o ejecutar…" (abre la paleta; bajo 720 px es una lupa), reloj "● en vivo · HH:MM:SS"
  (`Intl.DateTimeFormat` del idioma, 24 h; bajo 1100 px sin la palabra, oculto bajo 600 px), tema ☀/🌙, idioma, usuario
  (→ `/account`) y salir.
- Rutas en `src/app/routes.tsx`: `AppRoute = { path, element, perm?, module?, nav?, pending? }`, `element` con carga diferida
  `lazy(() => import('../features/<modulo>/<Pantalla>'))` (la pantalla exporta `default`). `appRoutes` = internas (dentro del
  shell, con sesión); `publicRoutes` = sin sesión. `module`/`perm` se aplican solos (pantallas 'Módulo apagado' / 'Sin permiso');
  `perm: 'a|b'` = cualquiera de los dos (como `[RequirePermission("a|b")]` del API; lo dividen `RouteGate`, `ModuleGate` y
  `visibleNav`). `nav: { group: NavGroupKey, key, order? }` la pone en el menú con el título `nav.<key>.title`
  (`navTitleKey(key)`) y el subtítulo `nav.<key>.subtitle` (`navSubtitleKey(key)`, se ve en la paleta y en la pantalla
  pendiente); `order` = posición en la maqueta × 10. Para agregar una pantalla solo se añade su entrada ahí. `/` es Pulso
  (`features/analytics/Pulse`, por paneles desde F8a: ver "Pulso del día por paneles" abajo; siempre consulta `GET /pulse`, que
  no exige permiso ni módulo, y un 403 no redirige a 'Módulo apagado'); cada indicador o gráfico tiene "Rango" (mi rango
  de fecha, `PUT .../my-date-range`: preferencia por usuario con solo `analytics.view`; en CUSTOM el `toUtc` del DTO es exclusivo y
  se muestra el día anterior). El panel WAREHOUSE es 'Almacén' (`WarehousePulsePanel`; F6: saldo en mano/disponible,
  recibos abiertos, tareas pendientes por tipo, conteos abiertos; calculado en cliente con `take=1`, sin rango). F7A: filtro de
  almacén (a las seis tarjetas) y `CategoryProductPicker` (solo a En mano, Disponible —con 'Reservado'— y Bajo mínimo:
  `GET /api/v1/products?belowMin=true&take=1` → `total`; con producto, 'Sí/No' buscando su SKU con `belowMin=true`); los
  documentos llevan la marca 'almacén'. La selección se guarda en localStorage (`teikem.pulse.warehouseFilter.<tenant>.<usuario>`,
  `useWarehouseFilter` en `features/analytics/api.ts`) y lo que ya no existe se descarta sin error (`sanitizeWarehouseFilter`). `/account` es `features/account/AccountPage`
  (pestañas Perfil, Contraseña, MFA y Sesiones; `?tab=password|mfa|sessions` abre una pestaña directamente).
- `useSession()` (`app/session.tsx`) → `{ me, isAuthenticated, isLoading, error, tenantId, lang, setLang, logout, switchTenant,
  permissions, modules, reloadMe }`. `me` es `MeDto` de `GET /api/v1/me` (clave de consulta `ME_QUERY_KEY`).
  `setLang('en')` cambia diccionario y `Accept-Language` e invalida las consultas; no desmonta la pantalla ni el menú.
  `switchTenant(id)` → `POST /api/v1/auth/switch-tenant`, limpia la caché y vuelve a `/`. `logout()` revoca el refresh token y va a `/login`.
  `reloadMe()` vuelve a pedir `me` (p. ej. tras activar MFA).

## Menú y pantallas pendientes (`src/app/routes.tsx`, `src/app/Placeholder.tsx`)
El menú tiene los 41 ítems de la maqueta aunque la pantalla no exista: un ítem sin pantalla se declara con `pending({...})`,
que pone `Placeholder` (título y subtítulo del ítem, "Esta pantalla llega en un lote posterior." y "Abrir otra pantalla", que
abre la paleta) con los mismos `perm`/`module` que tendrá la pantalla real — el menú ya se filtra como al final.
```tsx
pending({ path: '/system/audit', perm: 'admin.audit', module: ModuleKeys.System, nav: { group: 'system', key: 'audit', order: 60 } }),
// al llegar la pantalla real, la misma fila pasa a:
{ path: '/system/audit', element: lazy(() => import('../features/system/AuditScreen')), perm: 'admin.audit', module: ModuleKeys.System, nav: { group: 'system', key: 'audit', order: 60 } },
```
- Textos del ítem: `nav.<key>.title` y `nav.<key>.subtitle` en `es.json`/`en.json` (los `nav.*` de la maqueta); grupo:
  `nav.groups.<group>`. Un ítem nuevo = su fila aquí + sus dos textos.
- `redirectTo(to)`: `element` de una ruta que dejó de ser pantalla propia (sin `perm`/`module`/`nav`: la guarda es la del
  destino); `<Navigate replace>`. Hoy `/warehouse/tasks` → `/warehouse/receipts?tab=putaway` y `/warehouse/dock-appointments` →
  `/warehouse/cross-dock-plans?tab=appointments`.
  `{ path: '/warehouse/tasks', element: redirectTo('/warehouse/receipts?tab=putaway') },`
- `redirectKeepingQuery(pathname, mapSearch?)`: igual, pero conserva la consulta de la dirección anterior (`mapSearch` la
  ajusta, lógica pura). Hoy `/warehouse/inventory` → `/warehouse/kardex` con `legacyInventorySearch` (sin `tab` era Saldos →
  `tab=balances`; `tab=kardex` → sin parámetro; los filtros se quedan).
  `{ path: '/warehouse/inventory', element: redirectKeepingQuery('/warehouse/kardex', legacyInventorySearch) },`
- `redirectWithParams(pathname, mapSearch(search, params))` (Lote 13): igual, pero la consulta nueva se arma también con los
  parámetros de la RUTA vieja (`:publicId`); conserva el `#hash`. Para una ficha que pasó a elegirse en una lista con un
  parámetro. Hoy `/warehouse/receipts/:publicId` → `/warehouse/receipts?receipt=<publicId>` (`legacyReceiptSearch`:
  `receipt` primero, los demás parámetros se quedan). Enlaces nuevos a un recibo: directo a `?receipt=` (así lo genera la
  Actividad reciente).
  `{ path: '/warehouse/receipts/:publicId', element: redirectWithParams('/warehouse/receipts', legacyReceiptSearch) },`
  Lote 14 (P8): igual `/warehouse/cycle-counts/:id` → `/warehouse/cycle-counts?count=<id>` (`legacyCountSearch`); la ficha
  propia del conteo se borró y los enlaces (Kárdex, Actividad reciente, descuadres) van directo a `?count=`.
- Pestañas enlazables: una lista con `Tabs` cuya pestaña deba poder abrirse desde un enlace la guarda en `?tab=` con
  `useSearchParams` (la primera pestaña = sin parámetro; valor desconocido = la primera), como `AccountPage`, Recibo
  (`asns|putaway`), Recolección (`replenish`), Cruce de muelle (`appointments|tasks`), Productos e
  inventario (`categories`), Transferencias y ajustes (`transfers`, Lote 14) y Kárdex de movimientos
  (`balances|reconciliation`).
- Lote 14 (D1): `/warehouse/inventory-adjustments` (la vieja 'Ajustes de inventario', faltantes de compra) salió del menú y es
  `redirectTo('/warehouse/purchase-orders')`: los faltantes se resuelven solo desde la pestaña Faltantes de cada orden.
- `<Placeholder navKey="audit" icon? brand? />`: `icon` = ícono del grupo (lo pone `pending`); `brand` = marca pequeña de Teikem
  arriba del aviso (por defecto `<BrandMark size={40} alt="" />`; `brand={null}` la quita).

## Paleta de comandos (`src/kernel/ui/CommandPalette.tsx`, `commandPaletteStore.ts`)
El shell la monta una vez con los ítems visibles del menú (mismo orden y grupos); se abre con "Buscar o ejecutar…", la lupa
(bajo 720 px, a pantalla completa) o los atajos `/` y Ctrl/⌘+K fuera de un campo de texto y sin otro diálogo abierto. Filtro
libre por título y subtítulo (`matchesQ`: sin mayúsculas ni acentos, cada palabra), ↑/↓ + Enter abre, Esc o clic fuera cierra.

| Pieza | Props / firma | Uso |
|---|---|---|
| `CommandPalette<T extends CommandItem>` | `open`, `items: T[]`, `onSelect(item)`, `onClose()` | diálogo `.scrim.cmdp > .pal` (combobox + listbox con `aria-activedescendant`); no se cierra solo al elegir |
| `CommandItem` | `{ id, group, groupLabel, title, subtitle?, icon? }` (textos ya traducidos) | un destino; los de un grupo, juntos |
| `openCommandPalette()` / `closeCommandPalette()` / `useCommandPaletteOpen()` | estado global | abrirla desde cualquier pantalla: `<button onClick={openCommandPalette}>` |
| `useCommandPaletteShortcut(onOpen?)` | hook | atajos `/` y Ctrl/⌘+K (lo usa el shell) |
| `filterCommands(items, q)`, `groupCommands(items)` | lógica pura | filtro y agrupación de la lista |

## Tema claro/oscuro (`src/kernel/ui/theme.ts`)
`data-theme="light" | "dark"` en `<html>` (tokens de `styles/tokens.css`), guardado en localStorage `teikem.theme`; sin elección
guardada, el del sistema (`prefers-color-scheme`). `initTheme()` en `main.tsx` antes de pintar; `setTheme('light')` cambia solo el
atributo (no desmonta nada); `useTheme()` → tema actual, para lo que dependa de él (p. ej. la variante de la marca).
```tsx
const theme = useTheme()
<button onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{t('shell.theme.light')}</button>
```

## Marca (`src/kernel/ui/Brand.tsx`, archivos en `public/brand/`)
Los archivos son copia del paquete `Logos/` (no se editan aquí: se cambian en `Logos/` y se vuelven a copiar). Regla de la
maqueta (`brandLogoFor`): tema oscuro → variante `-inv` (trae fondo `#0B2C66`); claro → la normal; el idioma elige el lema.
El `src` cambia al cambiar idioma o tema sin recargar ni desmontar. Sin logo por compañía (no hay backend para guardar los
archivos: pendiente). **Colores por compañía** (lote F9, Ajustes → Marca; `Tenant.BrandingJson`):
- `brandTheme.ts` (puro, portado de la maqueta): `BRAND_PRESETS` (13 temas), `DEFAULT_BRAND`, `BrandSettings` (`{ preset,
  useCustom, custom: { flow, money, neutral } }`), `parseBranding(json)` / `serializeBranding(b, jsonAnterior)` (conserva otras
  claves), `brandColors`, `deriveAccent`, `deriveSurfaces`, `brandChecks(b)` (contraste WCAG contra el panel en los dos modos:
  texto ≥ 7, atenuado y acentos ≥ 4.5; matiz entre acentos ≥ 40°) / `brandChecksPass`, `brandCssVars(b, modo)` (vacío con la
  marca de siempre: no se toca `tokens.css`; nunca los colores de estado), `contrastRatio`, `hueDistance`, `isValidHex`.
- `<TenantBrand enabled />` (lo monta `SessionProvider`): escribe esas variables en `<html>` según el tema activo.
  `setBrandPreview(b | null)` (`brandPreview.ts`) = vista previa sin guardar (Ajustes → Marca); `applyBrandVars(el, b, modo)`.
  ```tsx
  setBrandPreview(draft)                       // toda la app se ve con el borrador
  await save.mutateAsync({ brandingJson: serializeBranding(draft, settings.brandingJson) })
  ```
  La validación de contraste y matiz es solo de pantalla: el servidor debe repetirla (pendiente de backend).

| Pieza | Props / firma | Uso |
|---|---|---|
| `BrandLockup` | `tagline?` (por defecto true; false = `teikem-2-horizontal-notagline`), `className?` | `<img alt="Teikem">` símbolo + TEIKEM + lema, ancho del contenedor (`.brand-lockup`, alto por proporción) |
| `BrandMark` | `size?` (px, cuadrado; 44 por defecto), `alt?` (`''` = decorativa), `className?` | solo el símbolo (`teikem-symbol.svg`, igual en ambos temas) para espacios chicos |
| `brandLockupSrc(lang, theme, tagline?)`, `BRAND_SYMBOL_SRC` (`brandAssets.ts`) | lógica pura | ruta del archivo (p. ej. para una prueba o un `<link>`) |

```tsx
<div className="auth-brand"><BrandLockup /></div>          {/* lockup por idioma y tema */}
<BrandMark size={44} alt="" />                              {/* barra colapsada */}
<Placeholder navKey="audit" brand={null} />                 {/* pendiente sin marca */}
```
Dónde va: barra lateral (lockup a todo el ancho con `drop-shadow(0 4px 14px var(--brand-glow))`; colapsada, `BrandMark` de
44 px; en el cajón móvil, siempre el lockup), `AuthLayout` (login, MFA, selección de compañía: lockup centrado arriba del
título), `<Splash full />` (lockup centrado sobre el indicador) y `Placeholder`. `index.html`: `favicon.ico`, PNG 256,
`apple-touch-icon` 180, `theme-color #0B2C66`, título "Teikem".

## Autenticación (`src/kernel/auth`)
- `login(email, password)` → `{ status: 'ok' } | { status: 'mfa_required', enrollmentRequired }` (AuthResultDto). La
  compañía nunca se pregunta (2026-09-30): el API entra a la predeterminada (o la primera por nombre) y se cambia con el
  selector de la cabecera (`switchTenant`). Pantallas: `/login`, `/mfa` (`features/auth`).
- `verifyMfa(code)` (challenge como Bearer → `/api/v1/auth/mfa/verify`); si el tenant exige MFA y el usuario no lo tiene:
  `enrollMfaWithChallenge()` → `confirmMfaWithChallenge(code)` (códigos de recuperación) → `verifyMfa`.
- `useReauth()` → `{ reauth(): Promise<boolean> }`: abre el modal (contraseña + código MFA si `me.mfaEnabled`,
  `POST /api/v1/auth/reauth`) y actualiza el access token. El cliente ya lo invoca solo ante 403 `aal2_required` y reintenta la
  acción; llama `reauth()` tú solo para pedirlo antes de una acción sensible. Lo monta `ReauthProvider` en la raíz.
- Tokens en memoria + `sessionStorage` (`tokens.ts`: `getTokens`, `setTokens`, `clearTokens`, `subscribeTokens`); refresh con rotación.

## Acceso (`src/kernel/access`)
- `<Can perm="orders.create" fallback?>…</Can>` (con arreglo exige todos; `perm="a|b"` = cualquiera), `useCan('a', 'b')` (todos),
  `useCanAny('admin.users', 'admin.roles')` (al menos uno), `useModule('CATALOG')`, `useAccess()` → `{ permissions, modules }`
  (Sets). Lógica pura: `permAllowed('a|b', permissions)`.
- `<ModuleGate module="CATALOG" perm?>…</ModuleGate>`: 'Módulo apagado' si el módulo no está encendido; 'Sin permiso' si falta `perm`.
- `ModuleKeys` (espejo de `ModuleKeys` del dominio: `LTL_GROUND`, `COD`, `WMS_LOTSERIAL`, `CROSSDOCK`, `CATALOG`, `ANALYTICS`, `SYSTEM`…).
- `ForbiddenScreen`, `ModuleOffScreen`: pantallas propias. En pruebas: `<AccessProvider permissions={[...]} modules={[...]}>`
  dentro de un `MemoryRouter`.

## Idioma (`src/kernel/i18n`)
- En componentes: `const t = useT()` → `t('clave.anidada', { param })`; `useLang()` → `'es' | 'en'`. Fuera de React: `t()`.
- Diccionarios `es.json` / `en.json` anidados por sección (`common`, `errors`, `auth`, `access`, `shell`, `nav`, y una sección
  por módulo: `clients.*`, `orders.*`…). Falta en inglés → se usa el español; falta en ambos → se muestra la clave (y aviso en
  consola en desarrollo). `{nombre}` se sustituye con los parámetros.

- **Idioma guardado en el servidor** (`i18n/langSync.ts`): `useSession().setLang` guarda local y, con sesión, manda `PUT /api/v1/me/language`
  una vez por cambio (sin sesión no llama; si falla la red queda pendiente y se reintenta en el siguiente cambio o login). Al cargar `me`,
  `reconcileLang(me.preferredLang)` aplica el idioma de la cuenta SOLO si el navegador no tiene elección guardada (`hasStoredLang()`).
- **Paridad es/en (F8, compuerta)**: `i18n/parity.test.ts` falla si una clave está en un diccionario y no en el otro, si los `{marcadores}`
  no coinciden, o si un texto de más de 12 caracteres quedó igual en los dos idiomas sin estar en `SAME_IN_BOTH` (con su porqué).
  `i18n/literals.test.ts` recorre los `.ts/.tsx` de producción y falla ante español escrito directo (texto JSX, `title`/`placeholder`/
  `aria-label`/`alt`/`label`, `toast`/`confirm`/`doc.text` de jsPDF, o una frase clara en cualquier cadena). Arreglo: `t('clave')`
  en es y en; los ejemplos de un placeholder también (`integrations.examples.*`). Una función pura que arma texto recibe los textos
  ya traducidos por parámetro (p. ej. `legacyToReaders(e, names)`) o usa `t()` de `kernel/i18n`. Excepción solo con porqué en
  `EXCEPTIONS` (datos que se guardan, espejos del servidor, patrones del texto del servidor, nombres propios); `throw new Error('Componente: …')`
  y los que nombran un `<Componente>` son invariantes de programación y no cuentan.
  ```ts
  <TextInput placeholder={t('integrations.examples.subject')} />   // no placeholder="PR Orden"
  throw new Error(t('auth.errors.noSession'))                        // lo puede ver la persona
  throw new Error('NumberingTab: falta el contexto de las filas')    // invariante: no cuenta
  ```

## Estilos (`src/styles`)
- `tokens.css`: variables de la maqueta (paleta oscura por defecto, `data-theme="light"`), `--flow` (operación) y `--money` (dinero).
- `base.css`: clases de la maqueta: `.head`, `.btn(.flow/.money/.sm/.block)`, `.panel .ph2 (.r = contador) .pb` (panel de
  contenido en pantalla: lo pinta `Panel`), `.pal .pi .pb .ft` (solo modales y la paleta de comandos, dentro de `.scrim.on`), `.chip` + `.s-cap/.s-wh/.s-disp/.s-route/.s-deliv/.s-cod/.s-fail/.s-warn`,
  `.lst` (tabla), `.f` + `.ferr` + `.r2/.r3` (formularios), `.sw` (toggle; bajo 720 px su texto envuelve solo, no hace falta repetirlo en cada pantalla), `.filters`, `.seg`, `.msel`, `.qrow .qbox`, `.empty`,
  `.note`, `.tag`, `.toast`, `.spin`. Breakpoints: 900 px (cajón), 720 px (tablas a tarjetas), 480 px (una columna; un filtro
  por renglón). `.filters` es flex que envuelve (cada `.f` desde 140 px, crece; `.span2` el doble): sin columnas vacías.
  Todo `<select>` de una opción (sin `multiple`/`size`) pierde la flecha nativa y lleva un chevron SVG a la IZQUIERDA
  (`--select-chev`, 9 px del borde, `padding-left:29px`), igual que `SearchSelect`/`CategoryProductPicker`. Un `<select>`
  con estilo en línea no debe usar el shorthand `background` (borra el chevron) ni fijar el padding izquierdo por debajo de 29 px.
  `.md` (maestro-detalle a dos columnas, 280 px + resto; una columna bajo 720 px) + `.domlist`/`.domit(.on)` (lista de la
  izquierda: botón por fila, con chip de origen y contador opcional `.cnt`) — patrón de "Catálogos de valores" (F8a P6) y
  cualquier pantalla con una lista de la izquierda y el detalle a la derecha; bajo 720 px usa un `<select>` en vez de `.domlist`.
  `.unrow` (fila de lista de la maqueta: ancho completo, borde inferior, `.meta` en tono tenue; como `<button className="unrow">`
  es una fila elegible sin estilo nativo y `.unrow.on` = la elegida, fondo `--flow-bg`) — lista maestra de Recibo.
  `.rcp-cols` (Lote 13, `warehouse.css`): el de Recibo, 340 px + resto
  (`.cols 340px 1fr` de la maqueta), una columna bajo 720 px con la lista arriba (alto máx. 260 px).
  Lote 14 (`warehouse.css`): `.qty-in`/`.qty-out`/`.qty-zero` (cantidad que entra, sale o neutra), `.seg.adj-dir` (Subir/Bajar),
  `.filters > .f-na` (filtro que la pestaña no aplica: atenuado, `display: contents`; `.f-na.empty` = sin valor, se oculta
  bajo 720 px) + `.filters-note` (ayuda bajo la barra),
  `.kx-facts` (rejilla `dl` de datos de solo lectura que envuelve a 360 px), `.kx-doc` (recuadro del documento de origen).

## Datos comunes (`src/kernel/catalogs`, `src/kernel/custom-fields`, `src/kernel/dsl`)
- `useLookups(domain, { includeDisabled?, enabled? })` → `useQuery` con `LookupOption[]` (`{ code, label, description, sortOrder,
  isEnabled }`) de `GET /api/v1/catalogs/{entity}` (caché 10 min; `code` = InternalCode que se envía al API).
  `const { data: regions = [] } = useLookups('Region')`. `includeDisabled` solo para pintar valores históricos.
- `useStatuses(domain, { includeDisabled? })` → `StatusOption[]` (`{ code, label, color, stageKind, isInitial, isEnabled,
  sortOrder, icon }`) de `GET /api/v1/status/{entity}`, ordenados. `color` es `#hex` validado o null. `StageKinds` =
  `PIPELINE | LATERAL | TERMINAL`. También: `useStatusHistory(entityType, id)`, `useLateralEntries(entityType)`,
  `usePipelineValidation(domain)`, `catalogKeys` (claves de consulta para invalidar).
- `useTenantSettings(enabled = true)` → `useQuery` con `TenantSettingsDto` de `GET /api/v1/tenant/settings` (compañía activa; solo
  exige sesión, sin permiso ni módulo; caché 10 min, 403 sin sacar de la pantalla; clave `catalogKeys.tenantSettings`): p. ej.
  `defaultServiceType`/`defaultPackageType` (código o null). `lookupLabelOrCode(code, options)` → etiqueta del código entre las
  opciones de `useLookups` (sin distinguir mayúsculas), el código si no está, null sin código. Lo usa Empacar:
  ```tsx
  const { data: settings } = useTenantSettings()
  const { data: serviceTypes = [] } = useLookups('ServiceType')
  const defaultService = lookupLabelOrCode(settings?.defaultServiceType, serviceTypes)   // 'Estándar' | 'OLD' | null
  ```
- `<StatusChip domain="OrderStatus" code={dto.statusCode} label?={dto.statusLabel} />`: píldora con etiqueta y color del tenant.
- `<StatusPipeline domain="OrderStatus" entityType="TRANSPORT_ORDER" entityId={id} currentCode={dto.statusCode}
  onTransition={(toCode, comment) => mutation.mutateAsync({ toCode, comment })} disabled={!canChange} />`: etapas del
  pipeline (hechas/actual/pendientes), laterales y terminales como píldoras, y botones con las transiciones que el servidor
  aceptaría (réplica de `StatusService`: siguiente etapa; laterales/terminales según `/status/lateral-entries/{entityType}`;
  desde un lateral, volver a la última etapa del historial o la siguiente). Abre un diálogo con comentario opcional (máx. 500);
  si `onTransition` lanza, muestra el error del servidor sin cerrar. Pasa `entityId` para que el regreso desde un lateral
  sea exacto. `manualTargets={['SENT', 'CANCELLED']}` limita los botones a esos códigos cuando las demás transiciones las
  dispara el sistema (p. ej. PARTIAL/RECEIVED de una orden de compra al confirmar el recibo). `/status/{entity}/validate` se consulta para avisar si la configuración del tenant tiene errores (no da
  transiciones). `lateralOnly` (Lote F-C2): solo los desvíos que permiten las reglas del tenant y, desde un lateral, el regreso EXACTO a la etapa de la que salió ("Volver a X"); nunca avance, cierres ni confirmación. Sin `onTransition` (o con `disabled`) es solo lectura. Lógica pura: `allowedTransitions`, `lateralMoves`, `lastPipelineStage`, `stepStates`.
- `<StatusHistory entityType entityId domain? />`: historial (más reciente arriba) con quién, cuándo y comentario.
- `<CustomFieldsForm entityType="CLIENT" entityId={id} form={form} name?="customFields" disabled? />`: pinta dentro del formulario
  de la pantalla los campos de `GET /api/v1/custom-fields/definitions?entityType=` por tipo (TEXT, NUMBER, DATE, DATETIME,
  BOOL, SELECT, MULTISELECT, LOOKUP_REF; SELECT con `refEntity` usa el catálogo; MULTISELECT usa `SearchMultiSelect`, con buscador), con el valor de
  `GET /values/{entityType}/{id}` (o el `defaultValue` en el alta). Valida en cliente obligatorio, tipo y `validationJson` (DSL).
  Los valores viven en `form` bajo `customFields.<fieldKey>`. Guardar: `const { save } = useSaveCustomFields('CLIENT')` y en el
  submit (tras crear el registro) `const problem = await save(id, form)` → `PUT /values/{entityType}/{id}`; null = guardado;
  si no, los errores quedan bajo cada campo y `problem.title` va al toast. Conversión pura: `toFormValue`, `fromFormValue`,
  `validateCustomField`.
- `evaluateRule(rule, row)` / `matches(row, rule)` / `compileFilter(rule)` / `referencedFields(rule)` / `validateValue(value,
  validationJson)` (`src/kernel/dsl`): misma semántica que `RuleEvaluator.cs` (and/or/not y arreglo = and; eq, ne, gt, gte, lt,
  lte, contains, startsWith, endsWith, in, notIn, between, isNull, notNull, isTrue, isFalse; números como números, fechas como
  fechas —sin zona = UTC—, texto sin distinguir mayúsculas; campo sin distinguir mayúsculas). `validateValue` devuelve motivos
  con código (`minLength`, `maxLength`, `pattern`, `patternInvalid`, `min`, `max`, `minDate`, `maxDate`) para traducir con
  `customFields.errors.<code>`. Casos de `RuleEvaluatorTests.cs` portados en `RuleEvaluator.test.ts`.

## Componentes UI (`src/kernel/ui`)
Importa de `../../kernel/ui` (barril `index.ts`). Estilos propios en `ui.css` (cada componente lo importa; no toca `base.css`).
Todos los textos que reciben (`label`, `header`, `title`…) llegan ya traducidos con `t()`.

| Componente | Props | Uso |
|---|---|---|
| `Panel` | `title?`, `icon?` (ícono antes del título), `badge?: string \| number` (contador a la derecha, misma línea), `subtitle?` (solo texto descriptivo, en su propia línea; un conteo va en `badge`), `actions?`, `footer?`, `flush?` (cuerpo sin padding, para tablas), `children` | panel de contenido en pantalla de la maqueta: `.panel` (radio 13 px, sin sombra ni recorte: los desplegables salen) con cabecera `.ph2` de una sola línea (ícono + título `h2` + contador `.r` + acciones), cuerpo `.pb` y pie `.ft`. No es un modal: los modales son `Modal`/`ConfirmDialog` (`.scrim > .pal`, radio 15 px con sombra); nunca uses `.pal` para contenido en pantalla. `<Panel flush icon={<IconWarehouse />} title={t('warehouse.list.title')} badge={data ? rows.length : undefined}>` |
| `Panel` **plegable** (sección que se abre y se cierra; no hay otro `Collapsible`/`Accordion` en el kit: es este) | `collapsible`, `defaultCollapsed?` (cerrado de entrada), `summary?` (UNA línea de resumen visible solo cerrado, p. ej. «Despachados: 12 órdenes»), `storageKey?` (recuerda abierto/cerrado en el navegador, `teikem.panel.<clave>`; sin ella no se recuerda entre visitas), `collapsed?` + `onCollapsedChange?(collapsed)` (Lote 264: modo controlado, para conservar el estado fuera del panel —p. ej. mientras se cambia de pestaña— o montar el cuerpo solo la primera vez que se abre) | flecha (`button.kit-fold` con `aria-expanded`, `aria-controls` = cuerpo, `aria-describedby` = título; Intro/Espacio la activan; foco visible del tema) y un clic en la parte libre de la cabecera también abre y cierra (botones, enlaces y campos de la cabecera hacen lo suyo). Cerrado: se ven título, ícono y contador; las acciones, el pie y el cuerpo se ocultan, pero el cuerpo **sigue montado** (conserva lo escrito y sus consultas siguen vivas; si el cuerpo es caro y no se necesita cerrado, móntalo tú solo cuando `onCollapsedChange(false)` llegue). Clases propias `kit-fold*`, `kit-collapsed`, `kit-summary`, `kit-body-off`. `const [closed, setClosed] = useState(true)`<br>`<Panel collapsible collapsed={closed} onCollapsedChange={setClosed} title={t('x.title')} summary={t('x.summary', { n })}>`<br>`{everOpened && <Lista />}</Panel>` |
| Íconos de pantalla (`screenIcons.tsx`) | `IconBox`, `IconLayers`, `IconCash`, `IconUsers`, `IconChart`, `IconGear` (grupos del menú, `NAV` de la maqueta; `app/icons.tsx` los reexporta), `IconPin` ('pin'), `IconRoute` ('route') e `IconPhoneFormat` ('print': panel Teléfono; alias `IconPrint`, Lote F-G1) de Ajustes de la compañía (lote F9), e `IconWarehouse`, `IconGrid`, `IconCart`, `IconCheckin`, `IconBasket`, `IconClip`, `IconSwap`, `IconDoc`, `IconClock`, `IconLock`, `IconPencil` (`ICONOF` de la maqueta), `IconTag` ('tag': KPI "Con número de serie") e `IconCheck` ('check' de la maqueta, de `icons.tsx`: estados vacíos "todo resuelto") | el `icon` de `Panel` es el que la maqueta da a la pantalla en el menú (Almacenes → `IconWarehouse`, Ubicaciones → `IconGrid`, Productos e inventario/Órdenes → `IconLayers`, Compras → `IconCart`, Recibo → `IconCheckin`, Transferencias y ajustes → `IconPencil` (Lote 14: el lugar y el ícono de la vieja 'Ajustes de inventario'), Recolección → `IconBasket`, Conteo → `IconClip`, Cruce de muelle → `IconSwap`, Kárdex → `IconDoc`, Usuarios → `IconUsers`, Roles → `IconShield` de `actionIcons`); una pantalla que no está en la maqueta usa el ícono de su grupo. `import { IconWarehouse } from '../../kernel/ui'` |
| `DataTable<T>` | `columns: DataColumn<T>[]`, `rows`, `rowKey(row)`, `sort?`/`onSort?`, `defaultSort?`, `page?`/`pageSize?`/`total?`/`onPage?`, `onPageSize?(size)` (servidor: el usuario cambió "Filas por página"), `pagination?` (por defecto true; false = todas las filas, sin rango ni selector), `rowActions?`, `onRowClick?`, `rowClassName?(row)` (clase extra de la fila y de su tarjeta; `'dim'` = atenuada, opacidad .55 de la maqueta para inactivos: `rowClassName={(p) => (p.isActive ? undefined : 'dim')}`), `empty?`, `loading?`, `label?`, `dense?`, `exportable?` (por defecto true), `exportFileName?` (base del archivo; por defecto `label` y luego el título del `Panel`), `exportRows?()` (filas a exportar en vez de las cargadas: `Promise<T[] \| {items, truncated}>`), `exportChildren?` (exportación agrupada con filas hijas, ver `exportChildren`), `forceCards?` (Lote 13: tarjetas aunque la ventana sea ancha —tabla dentro de un panel angosto de `SplitPane`, decidido con `useElementWidth`—; el pie no cambia), `continuationRows?(row)` (Lote F-C1: filas de CONTINUACIÓN por registro en la vista de tabla —una orden con un renglón por tipo de paquete—; el contenido sale de `DataColumn.continuation(row, i)`, la celda sin él queda vacía; siguen siendo UN registro para paginación, orden, clic y acciones, que solo van en la primera fila; en tarjetas no aplica: usa `cell`) | tabla (TanStack Table v9) con orden por columna (flecha ▲/▼, `aria-sort`, primer clic ascendente, vacíos al final), paginación (local por defecto, 25 filas) con pie completo y tarjetas bajo 720 px (título + "etiqueta: valor" + acciones; selector "Ordenar por"). Sin scroll horizontal de página ni scrollbar propio: las celdas y encabezados parten el texto, los números no (todos los encabezados con la misma letra, también los de columnas `align: 'end'`: solo las celdas numéricas van en monoespaciada); entre 721 y 1100 px baja el padding y con `dense` (automático desde `DENSE_COLUMNS` = 8 columnas contando acciones) usa `.densetbl` (tipografía y padding menores) |
| `DataColumn<T>` | `id`, `header`, `cell(row)`, `sortValue?(row)` (ordenable en cliente), `sortable?` (ordenable en servidor), `align?: 'end'` (número), `card?: 'title' \| 'hidden'`, `exportValue?(row)` (valor exportado explícito), `exportable?` (false = no se exporta: casillas, columnas solo visuales), `signed?` (número con signo +5 / -3 en el PDF agrupado de `exportChildren`), `continuation?(row, index)` (contenido de la columna en la fila de continuación `index` = 1…n, ver `continuationRows`) | definición de columna (la primera visible es el título de la tarjeta si ninguna dice `title`). Exportación: `exportValue`, si no el texto de `cell` ("—" = vacío; un número formateado igual a `sortValue` sale como número), si la celda no tiene texto (`StatusChip`, ícono) `sortValue` |
| `fetchAllPages(fetchPage, { pageSize?, max? })` (`kernel/api/fetchAllPages`) | `fetchPage(skip, take) → Promise<{ items, total }>` | recorre `skip/take` de a `EXPORT_PAGE_SIZE` = 200 hasta el `total` o `EXPORT_MAX_ROWS` = 10 000 y devuelve `{ items, truncated }`: es lo que recibe `exportRows` (DataTable avisa con un toast si `truncated`). `exportRows={() => fetchAllPages((skip, take) => unwrap(api.GET('/api/v1/x', { params: { query: { ...query, skip, take } } })))}` |
| `reportPdf.ts` (Lote 12; importar de `kernel/ui/reportPdf`, no está en el barril) | `downloadReportPdf(spec)`, `renderReportPdf(spec, { logo?, compress? })` → `jsPDF` en memoria; `ReportSpec` = `{ title, subtitle?, company?, user?, generatedAt?, locale, filters: {label,value}[], columns: {header, format?}[], sections: {title?, rows, subtotal?}[], totals?, summary?: {label,value,tone?}[], notices?, emptyText?, orientation? }`; `format` = `text` \| `quantity` \| `signed` \| `money` \| `unitCost` | PDF "de presentación" en el cliente (jsPDF + autotable con import dinámico): banda azul marino con el símbolo de Teikem (SVG de `public/brand/` rasterizado a PNG; si no se puede, solo texto), lema, compañía y fecha; título, "Generado el … por …", recuadro "Filtros aplicados" (vacío = "Sin filtros"), tarjetas de resumen y avisos; tabla con encabezado oscuro repetido por página, cebra, números a la derecha con separadores del idioma, fila de grupo por sección, subtotal (la etiqueta —primer valor— se funde con los vacíos que la siguen) y total general en azul marino; pie "Generado con Teikem · compañía" y "Página X de Y"; banda delgada en las páginas siguientes. Horizontal con más de 6 columnas. Textos del kit en `ui.report.*`; todo pasa por `pdfSafeText`. Lógica pura: `formatReportValue`, `buildReportBody`, `reportOrientation`, `reportFileName` (`reporte-de-inventario-advance-depot-2026-09-30.pdf`). `await downloadReportPdf({ title, company, user, locale: lang, filters, columns, sections, totals })` |
| `reportPdf.ts` — piezas compartidas (Lote F14) | `drawReportHeader(doc, spec, logo?)` → `y` donde empieza el cuerpo (banda, título, "Generado el … por …", "Filtros aplicados", resumen y avisos de la página 1; `ReportHeaderSpec`), `drawReportPageChrome(doc, { title, company })` (banda delgada de las páginas 2+ y pie "Página X de Y"; al final), `reportNoticeLines(doc, texto)` / `reportNoticeHeight(n)` / `drawReportNotice(doc, renglones, y)` (recuadro de aviso), `REPORT_LAYOUT` (`margin`, `thinBandHeight`, `footerHeight`), `REPORT_COLORS` | para otro reporte de marca con cuerpo propio (no tabla); `renderReportPdf` las usa y su salida no cambió (comparada byte a byte). `const y = drawReportHeader(doc, { title, locale, filters, summary }, logo)` … `drawReportPageChrome(doc, spec)` |
| `code128.ts` (Lote F14; importar de `kernel/ui/code128`) | `encodeCode128(valor)` → `{ text, values, checksum, modules, bars: {x, width}[], width }` (módulos; lanza si vacío o fuera de ASCII 32–126), `code128Values`, `code128Checksum`, `code128Unsupported(valor)` (caracteres que sobran), `isCode128Encodable`, `code128WidthFor(n)`, `CODE128_PATTERNS` (107), `CODE128` (inicios, cambios, parada), `CODE128_QUIET_ZONE` = 10 | codificador Code 128 puro: subconjunto B y C para corridas de dígitos (anexo E: inicio C con 2 dígitos o ≥ 4; en medio ≥ 6, al final ≥ 4; corrida impar = un dígito en B), verificador módulo 103, parada de 13 módulos. Validado contra python-barcode y zxing-cpp (`docs/frontend/loteF14-decisiones.md`). `const { bars, width } = encodeCode128('A-01-02')` |
| `barcodeReportPdf.ts` (Lote F14; importar de `kernel/ui/barcodeReportPdf`) | `downloadBarcodeReportPdf(spec)`, `renderBarcodeReportPdf(spec, { logo?, compress? })` → `jsPDF`; `BarcodeReportSpec` = `{ title, subtitle?, company?, user?, generatedAt?, locale, filters, groups: { title, rows: { value, title?, description?, meta? }[] }[], columns?: 'auto' \| 1 \| 2 \| 3, notices?, emptyText? }` | reporte carta vertical con un código de barras por elemento para imprimir y escanear el papel: encabezado y pie de `reportPdf`, resumen (Elementos, Con código, No caben, Omitidos) y una REJILLA de 3/2/1 columnas (automático: 3 si todos caben a módulo ≥ 0.25 mm con 10 módulos de silencio, si no 2, si no 1; con un máximo, desde ahí). Celda = título en negrita, descripción (2 renglones), línea gris y el código (barras vectoriales de 12 mm, módulo 0.33 mm que baja hasta 0.25, valor legible debajo). Cada grupo abre con su título a todo el ancho, que nunca queda solo al pie y se repite como "… (continuación)"; una fila de celdas nunca se parte. "No cabe" (sin código) solo si ni en 1 columna cabe; caracteres fuera de ASCII 32–126 = omitido; ambos listados en avisos al final. Puras: `barcodeModuleWidth`, `barcodeCellCodeWidth`, `chooseBarcodeColumns`, `planBarcodeReport`, `paginateBarcodeGrid`, `barcodeReportSummary`, `barcodeTopNotices`, `barcodeEndNotices`; `clampLines(doc, renglones, max, ancho)` (corta con "..."; Lote F15 la reusa la hoja de posición). Textos en `ui.barcodeReport.*`. `await downloadBarcodeReportPdf({ title, locale: lang, filters, groups: [{ title: 'Grupo 01 (2)', rows: [{ value: 'A01-1', meta: 'Zona RSV' }] }] })` |
| `binSheetPdf.ts` (Lote F15; importar de `kernel/ui/binSheetPdf`) | `downloadBinSheetsPdf(spec)` → `BinSheetPlan` (descarga `reportFileName(spec, printedAt)`), `renderBinSheetsPdf(spec, { compress? })` → `{ doc, plan }`; `BinSheetSpec` = `{ title, company?, warehouse?, locale, printedAt, bins: { code, details?: {label,value}[], products: { sku, name?, barcode? }[], printedAt?, key? }[], includeEmpty? }` | **hoja de posición** para pegar en el rack (carta vertical, vectorial): UNA posición por hoja (siempre página nueva), encabezado con el código grande + su Code 128 (módulo ≤ 0.5 mm) y el detalle "Zona RSV · Pasillo 01…", pie *Impresa el …* (`formatDateTime`, zona de la compañía) y el almacén. Hasta `BIN_SHEET_MAX_PRODUCTS` (10) productos por hoja; con más, hojas de 10 con *Hoja 2 de 2*. Cada producto = bloque con SKU grande, nombre (`clampLines`, 2–3 renglones) y el Code 128 de su **código de barras**, o del **SKU** si no tiene / no se admite / no cabe (`binSheetCodeChoice`); si ninguno sirve, solo texto + aviso al pie de la hoja (`barcodeEndNotices`). **Tamaño adaptable**: `binSheetBlockHeight(n, binSheetBodyHeight(renglonesDelAviso))` reparte el cuerpo entre los N (entre `BIN_SHEET_MIN_BLOCK_PT` y `BIN_SHEET_MAX_BLOCK_PT`); `binSheetBlockLayout(h, módulos)` → modo `stacked` (1–2 productos: código debajo a todo el ancho), `side` (3–10: a la derecha del texto) o `wide` (no cabe a la derecha), módulo entre `BARCODE_MIN_MODULE_MM` y `BIN_SHEET_MAX_MODULE_MM` (1 mm) con zona de silencio, barras de `BIN_SHEET_MIN_BAR_MM` a `BIN_SHEET_MAX_BAR_MM` (`_SIDE_` fuera de `stacked`). Vacías: se omiten (`omittedEmpty`) o, con `includeEmpty`, hoja *Sin productos*. Puras: `planBinSheets(bins, { includeEmpty })` → `{ pages, omittedEmpty, printedBins, withoutCode }`, `planSheetHeader`, `sheetModuleWidth`, `fitFontSize`, `chunk`, `binSheetNotices`. Textos en `ui.binSheet.*`. Validado decodificando con zxing-cpp (`docs/frontend/loteF15-decisiones.md`). `const plan = await downloadBinSheetsPdf({ title: 'Hojas de posición', locale: lang, printedAt, warehouse: 'ALM-01 · Principal', bins: [{ code: 'A-01', products: [{ sku: 'TORN-01', name: 'Tornillo', barcode: '7501234567890' }] }] })` |
| `binLabelPdf.ts` (Lote F16; importar de `kernel/ui/binLabelPdf`) | `downloadBinLabelsPdf(spec)` → `BinLabelPlan` (descarga `binLabelFileName(spec)` = `etiquetas-de-posicion-4x2-<compañía>-<día>.pdf`), `renderBinLabelsPdf(spec, { compress? })` → `{ doc, plan }`; `BinLabelSpec` = `{ title, company?, locale, size: '4x2' \| '4x4' \| '4x6', orientation?: 'auto' \| 'rotate', generatedAt?, bins: { code, details?: {label,value}[], key? }[] }` | **etiqueta de posición** para impresora térmica: UNA página por posición del **tamaño exacto** de la etiqueta (`BIN_LABEL_SIZES`: 4×2 = 288×144 pt apaisada, 4×4 = 288×288, 4×6 = 288×432 vertical), margen interno `BIN_LABEL_SAFE_MARGIN_IN` (0.1 in); `rotate` = la misma MediaBox con `/Rotate 90` (gira la página, no el contenido). Arriba el Code 128 del código exacto, horizontal, a todo el ancho con su zona de silencio (módulo `BARCODE_MIN_MODULE_MM`…`BIN_LABEL_MAX_MODULE_MM` = 1 mm, con `sheetModuleWidth`) y el alto que sobre (≥ `BIN_LABEL_MIN_BAR_MM`); debajo el código en letra grande (`fitFontSize` entre `BIN_LABEL_CODE_MIN_PT` = 10 y una proporción del alto; 2 renglones si no cabe) y los datos "Almacén ALM-01 · Zona RSV · …" (2 renglones). Todo en negro puro. Sin código posible: "No cabe" / "Sin código de barras…" en lugar de las barras y los avisos de `barcodeEndNotices` en el plan. Sin estado (no marca nada). Puras: `binLabelPage(size, orientation)`, `binLabelInner`, `binLabelCode(code, ancho)`, `planBinLabels(bins, size, orientation)` → `{ labels, tooWide, unsupported, withoutCode }`, `binLabelLayout(size, { symbolModules, codeUnitWidth, detailLines })`, `binLabelDetailSize`, `binLabelDetailsText`, `binLabelNotices`. Validado con zxing-cpp (`docs/frontend/loteF16-decisiones.md`). `const plan = await downloadBinLabelsPdf({ title: 'Etiquetas de posición', locale: lang, size: '4x6', bins: [{ code: 'A-01', details: [{ label: 'Zona', value: 'RSV' }] }] })` |
| `orderLabelLayout.ts` + `orderLabelPdf.ts` (Lote F-G1; importar de `kernel/ui/orderLabelLayout` y `kernel/ui/orderLabelPdf`) | `LABEL_KEYS` (9 elementos de la maqueta), `LABEL_POSITIONS`, `LABEL_SIZES`, `BUILT_IN_LAYOUT` (= `LabelLayout.BuiltIn` del servidor), `normalizeLayout(raw)` (lo raro cae al integrado; «como código» solo waybill/factura), `hasVisibleBarcode`, `sameLayout`, `planLabel(layout, data, texts)` → 3 renglones con celdas `l/c/r` y `barcodes` a todo el ancho, `printableLabels(labels)` (`withoutNumber`: paquetes sin número, sin label), `sampleLabelData`; `renderOrderLabelsPdf({ title, media: '4X6'\|'4X4'\|'4X2', rotate?, layout, texts, labels })` → `{ doc, pages, notFitting, withoutBars }`, `placeLabel(plan, media, measure)` (puro) | **label de envío**: una página del tamaño exacto por paquete; el **código de barras es el número del paquete** con «Paquete i de N»; COD en caja negra solo si > 0; todo negro, letra ≥ 6 pt; si no cabe se achica y si ni así, `notFitting`. La vista previa HTML (`features/printing/LabelPreview`) pinta el MISMO `planLabel` |
| `printPdf.ts` + `qzTray.ts` (Lote F-G1; `kernel/ui/printPdf`, `kernel/ui/qzTray`) | `printPdf(make(rotateInPdf), fileName, { connection, systemName, widthIn, heightIn, rotate }, deps?)` → `{ via: 'qz'\|'browser'\|'download', fallback?, detail? }`; `QzClient` (`connect()` → `'connected'\|'noLibrary'\|'notRunning'`, `findPrinters()`, `printPdf(printer, base64, opts)`), `createQzClient(security?, loader?)`, `getQzClient()`, `setQzClient(fake)` (pruebas), `apiQzSecurity` (certificado y firma del servidor), `loadQzLibrary` (`/vendor/qz-tray.js`), `qzConfigOptions`, `QZ_DOWNLOAD_URL` | **imprimir**: con `QZ_TRAY` y QZ Tray conectado, directo a la impresora del sistema por su nombre (PDF sin `/Rotate`, lo gira QZ); si no, diálogo del navegador en un iframe oculto (o descarga en teléfonos) con el motivo para avisar. El servidor nunca se conecta a una impresora |
| `exportChildren({ children, columns, emptyText, titleColumns? })` (`kernel/ui/exportChildren`, en el barril; armado y PDF en `exportGrouped.ts`, que `exportTable` carga bajo demanda) | `children(row) → C[] \| null` (hijas de la fila), `columns: DataColumn<C>[]` (mismas reglas de exportación: `exportValue`, texto de `cell`, `sortValue`, `exportable`, `align: 'end'`, `signed`), `emptyText` (PDF de una madre sin hijas), `titleColumns` (cuántas de las primeras columnas de la madre forman el título de la banda; 1) → `ExportChildren<T>` (el tipo de la hija queda encapsulado) | **exportación agrupada opcional** (madre con hijas, p. ej. recibos con sus líneas) para `ListPager.exportChildren` / `DataTable.exportChildren` / `exportTable(…, { children })`; sin ella todo sale igual que siempre. Excel/CSV: una fila **por hija** repitiendo las columnas de la madre (madre sin hijas = una fila con las de hija vacías). PDF (carta horizontal): el encabezado de las exportaciones (compañía, título, "Generado el …" y línea de filtros), un bloque por madre con banda (título = primeras `titleColumns` columnas; el resto como "etiqueta: valor" en 4 pares por renglón con anchos fijos; vacío = "-") y debajo la tablita de hijas (encabezado oscuro que se repite si cruza de página, cebra, números a la derecha con separadores del idioma, signo en `signed`); la banda no queda huérfana al pie; `emptyText` si no hay hijas; pie con el título y "Página X de Y". Las filas madre deben traer sus hijas (pide al API la lista con sus hijas en lote, p. ej. `includeLines=true`, nunca el detalle una por una). Lógica pura: `buildGroupedExportData`, `flattenGroupedExport`, `formatExportNumber`; `renderGroupedPdf(data, { title, locale, compress })` → `jsPDF` en memoria. Ejemplo: Recibo (`features/warehouse/receiptExport.ts`). `exportChildren={exportChildren({ children: (r) => r.lines, columns: lineCols, emptyText: t('…noLines'), titleColumns: 2 })}` |
| `RowAction<T>` | `key`, `label`, `onClick(row)`, `perm?` (guarda de permiso: sin él no se pinta), `visible?(row)` (guarda de estatus/`capabilities`), `disabled?(row)`, `tone?: 'flow' \| 'danger'`, `icon?` (de `kernel/ui/actionIcons`) | acciones por fila. Con `icon`, el botón es solo ícono (28×28, `.rowbtn`, como en la maqueta) y `label` pasa a ser su `aria-label`/`title`; sin `icon`, es el botón de texto de siempre. Toda acción de fila nueva lleva `icon` — solo se deja sin él cuando de verdad no hay un ícono claro para esa acción |
| `Filters` | `children`, `onClear?` (botón "Limpiar"), `label?` | fila `.filters` (flex que envuelve: los filtros se reparten todo el ancho del panel, sin huecos; uno por renglón a 480 px); "Limpiar" (`.filters-clear`) ocupa solo el ancho de su contenido. `SelectFilter`, `SearchSelect`, `DateRangeFilter` y `QBox` se anotan solos en la línea de filtros de las exportaciones (ver "Encabezado de las exportaciones y línea de filtros") |
| `FilterScope` / `ExportCompanyProvider` / `useRegisterFilter` / `useExportHeading` | `off?` / `company` / `(label, value \| null, ref?, enabled?)` / `() => () => { company, filters }` | ámbito de la línea de filtros y compañía de las exportaciones (los pone el shell; `Modal` = `off`). `<FilterScope><DetallePanel /></FilterScope>` |
| `SelectFilter` | `label`, `value` (`''` = todos), `onChange`, `options: {value,label}[]`, `allLabel?` (`null` = sin opción "Todos") | filtro de selección única |
| `DateRangeFilter` | `label`, `value: {from,to}` ('YYYY-MM-DD' o ''), `onChange`, `mode?: 'past' \| 'future' \| 'both'` | filtro de fecha compacto (2026-10-12): una celda normal con un desplegable de rangos (Todas las fechas, Hoy, Ayer, Últimos 7 días, Esta semana…, Personalizado); solo con «Personalizado» salen, en la misma línea, los campos Desde y Hasta. El valor sigue siendo `{from,to}` (el desplegable se deduce de las fechas); «hoy» y el primer día de la semana son los de la compañía; «Esta semana» = semana completa, «Últimos 7 días» termina hoy. `mode`: `'past'` (por omisión), `'future'` (ASN esperados) o `'both'` (citas de muelle). `presets?: DatePresetId[]` (Lote 256): lista propia en ese orden en vez del juego de `mode` (p. ej. un informe con período obligatorio sin «Todas las fechas»; «Personalizado» se agrega al final si falta y unas fechas vacías sin `all` en la lista se muestran como «Personalizado»): `<DateRangeFilter label={t('…period')} value={r} onChange={setR} presets={['today', 'yesterday', 'thisWeek', 'thisMonth', 'custom']} />`. Rangos puros en `datePresets.ts` (`matchPreset(range, ctx, mode, list?)`). Filtrar lo cargado con `inDateRange(iso, range)`; `EMPTY_RANGE` |
| `SearchSelect` | `label`, `options`, `value: string[]` (vacío = todos), `onChange`, `placeholder?` | selección múltiple con buscador (`.msel`), botones Todos/Ninguno; cierra con Escape o clic fuera. La flecha va a la izquierda del resumen (también en `CategoryProductPicker`) |
| `SearchMultiSelect` | `options`, `value`, `onChange`, `placeholder?`, `id?` (del botón, para `<label htmlFor>`), `labelledBy?`, `disabled?`, `invalid?`, `describedBy?`, `onBlur?`, `buttonRef?`, `single?` | el mismo control sin etiqueta propia, para un `.f` que ya tiene su `<label>` (formularios, campo personalizado MULTISELECT). Toda selección múltiple usa este control o `SearchSelect`, nunca una lista cruda de casillas. Con `single` se escoge UN valor (escoger otro lo reemplaza y el desplegable se cierra solo, sin «Todos»): `<SearchMultiSelect single id="sa-route-user" options={people} value={user} onChange={setUser} />` |
| `ClientSearchSelect` (2026-11-09) | `label`, `value: ClientFilterItem[]` (`{ publicId, label }`; vacío = todos), `onChange`, `includeInactive?`, `placeholder?`, `disabled?` | filtro «Cliente» de VARIOS clientes: `SearchSelect` en modo remoto sobre `GET /api/v1/clients?search=&includeInactive=` (opciones «Código · Nombre», 250 ms entre teclas, solo con el desplegable abierto, hasta 200 opciones con aviso «escriba más»); lo elegido queda arriba con su etiqueta y se anota en la línea de filtros. Par de `ProductSearchSelect` (`features/warehouse/pickers`). Lo usa Órdenes de venta. `const [clients, setClients] = useState<ClientFilterItem[]>([])` → `<ClientSearchSelect label={t('…client')} value={clients} onChange={setClients} includeInactive />` → `clientPublicId: clients.map((c) => c.publicId)` |
| `ComboSelect` | `options: ComboOption[]` (`{ value, label, hint? }`; `hint` = texto tenue que también se busca), `value` (`''`/null = ninguno), `onChange(value, option)` (`''`, null al quitar), `placeholder?`, `clearable?` (por defecto true: ✕), `loading?`, `disabled?`, `invalid?`, `required?`, `id?`, `aria-*`, `onBlur?` | selección ÚNICA con buscador sobre una lista local (catálogos, zonas…): combobox como `ClientPicker` (↑/↓/Enter/Escape, clic para reabrir) que filtra con `matchesQ` (etiqueta, valor o `hint`); Enter con el texto igual al valor o a la etiqueta de una opción la elige (lector de código de barras; `exactComboMatch` en `comboMatch.ts`). Úsalo en vez de un `<select>` cuando la lista es larga o se busca. En un `Field`: `ComboSelectInput` (`options`, `placeholder?`, `loading?`, `onPicked?(option)`; valor del formulario = `value`, `''` = ninguno). `<Field name="zoneType" label={t('…type')}><ComboSelectInput options={types} /></Field>`. **Opción «crear» (Lote 213, apagada por omisión):** `createLabel?(text)` + `onCreate?(text)` añaden AL FINAL de la lista la opción «crear lo escrito» (solo con texto escrito y la lista ya cargada; alcanzable con ↓, elegible con Enter o clic; con cero coincidencias queda resaltada, así que escribir un nombre nuevo + Enter la elige; Enter con el valor/etiqueta exacto de una opción sigue ganando). `onCreate` recibe el texto sin espacios sobrantes y la lista se cierra. `seedText?` abre la lista con ese texto (volver de cancelar una creación). Lo usa `ConsigneePicker` (`inline`) con `ConsigneeInlineForm` + `useInlineConsignee` (`features/consignees`): consignatario nuevo en línea sin ratón en la entrada rápida y la detallada |
| `QBox` + `matchesQ(q, ...texts)` | `value`, `onChange`, `placeholder?` | buscador libre sobre lo que se muestra: cada palabra de `q` debe aparecer en algún texto, sin mayúsculas ni acentos. Se aplica DESPUÉS de los filtros |
| `Chip` | `tone?: 'neutral'\|'cap'\|'wh'\|'disp'\|'route'\|'deliv'\|'cod'\|'fail'\|'warn'`, `color?` (hex del catálogo), `title?`, `children` | píldora que nunca envuelve. Para estatus usa `StatusChip` (catálogo del tenant) |
| `ExpiryChip` + `expiryChipInfo(state, days, superseded)` (Lote F-D1; `kernel/ui/ExpiryChip.tsx`, lógica pura en `expiry.ts`) | `state` (`expiryState` del API: `OK` \| `EXPIRING` \| `EXPIRED` \| `NO_EXPIRY`), `days?` (`daysToExpiry`), `superseded?` (`isSuperseded`) | chip de vencimiento de un documento (licencia, certificación; lo reutiliza la flota en F-D2): verde «Vigente», ámbar «Vence hoy» / «Vence en N días», rojo «Vencida hace N días», neutro «Sin vencimiento» y «Reemplazada» (un documento superado por otro más nuevo del mismo tipo no cuenta como vencido, gana sobre el estado). No recalcula fechas: usa lo que manda el servidor (ventana de 30 días). Textos `ui.expiry.*`. `<ExpiryChip state={doc.expiryState} days={doc.daysToExpiry} superseded={doc.isSuperseded} />` |
| `Modal` | `open`, `title`, `onClose`, `footer?`, `size?: 'sm'\|'md'\|'lg'`, `dismissible?` (false mientras guarda) | portal en `<body>`, `.scrim > .pal` con el padding del shell; Escape/clic fuera cierran; foco al primer control y vuelta al cerrar; su cuerpo va en `<FilterScope off>` (sus tablas exportan sin línea de filtros) |
| `ConfirmDialog` | `open`, `title`, `message`, `confirmLabel?`, `tone?: 'flow'\|'danger'`, `onConfirm()` (async), `onClose` | confirma bajas o acciones con guarda de estatus. Si `onConfirm` lanza (422 `status_rule`, 409…), muestra el mensaje del servidor y no se cierra |
| `Form` | `form` (de `useForm({ resolver: zodResolver(schema) })`), `onSubmit(values)` (async), `onError?(problem)`, `id?` (para `<button type="submit" form={id}>` en el pie del Modal) | si `onSubmit` lanza, `applyProblemDetails(err, form)` pone cada error bajo su `Field`; el título y los errores sin campo van en un aviso arriba del formulario |
| `keepEditsWhileSaving` (`kernel/ui/keepEdits.ts`) | `(form) => (saved) => void` | para un formulario que **sigue abierto** después de guardar: se llama al empezar `onSubmit` y su resultado reemplaza a `form.reset(guardado)`. Lo que la persona cambió mientras viajaba la petición se conserva y queda pendiente (con `reset` a secas se borraba solo). `const settle = keepEditsWhileSaving(form)` · `const updated = await save.mutateAsync(body)` · `settle(valuesOf(updated))` |
| `Field` | `name` (camelCase, como el DTO), `label`, `required?` (asterisco; la regla va en zod), `help?` (línea corta visible), `tip?` (Lote 230: ayuda larga plegada en un «?» junto a la etiqueta, con `HelpTip`; el control conserva su etiqueta), `hideLabel?` (Lote 13: la etiqueta queda solo para lectores de pantalla, `.sr-only`; el error y la ayuda se ven), `children` (un control) | etiqueta + control + ayuda + error (`.ferr`, `aria-invalid`, `aria-describedby`). `hideLabel` = campo dentro de una celda de una rejilla cuyo encabezado ya dice qué es; la etiqueta sigue siendo única por fila: `<Field name="qty" label={t('…qtyOfLine', { n: i + 1 })} hideLabel><NumberInput /></Field>` |
| `HelpTip` (Lote 230) | `label` (nombre accesible del botón, ya traducido: «Ayuda: Rotación»), `children` (el texto), `className?` | botón «?» (18 px, foco visible) que abre/cierra un recuadro `role="note"` en posición absoluta dentro del contenedor posicionado más cercano (en `Field tip` ocupa el ancho del campo: nunca scroll horizontal a 360 px); se cierra con el botón, con Escape (sin cerrar el `Modal` que lo contiene; el foco vuelve al botón) o tocando fuera. Colores del tema. Para no llenar un formulario ancho de párrafos de ayuda: `<Field name="packQty" label={t('…packQty')} tip={t('…packHelp')}><NumberInput /></Field>` o suelto `<HelpTip label={t('ui.helpTip.about', { label })}>{texto}</HelpTip>` |
| Controles de `Field` | `TextInput` (`type?`: text, email, tel, url, password, search, `time` = 'HH:mm'), `NumberInput` (valor `number \| null`; vacío = null → `z.number().nullable()`), `Select` (`options`, `placeholder?`; valor string, '' = sin elegir), `DateInput` ('YYYY-MM-DD'), `Toggle` (`text?`; boolean), `TextArea` (`rows?`), `ClientPickerInput` (`includeInactive?`; valor publicId o null) | se registran solos en el formulario con el `name` del `Field`; aceptan los atributos nativos (`maxLength`, `min`, `placeholder`…) |
| `PasswordBox` (`kernel/ui/PasswordBox`) | atributos nativos del `<input>` (sin `type`), `pin?` (sin aviso de mayúsculas), `noSave?` (Lote 271: el navegador no autocompleta ni guarda: `autoComplete="new-password"`, `name` neutro `confirmation-secret` y marcas para los gestores de contraseñas) | el único campo de contraseña/PIN de la web: ojito y aviso «Las mayúsculas están activadas». `noSave` solo para confirmaciones (la contraseña al «Enviar pedido»), nunca en el login: `<PasswordBox id="wz-pwd" noSave value={pwd} onChange={(e) => setPwd(e.target.value)} />` |
| `PhoneInput` + `CallingCodeInput` (+ `PhoneRow`) | **El teléfono se captura siempre con este par**: prefijo («+1», solo números, hasta 4) y número. Solo entran dígitos; con el prefijo de la compañía (o sin prefijo) el número se va pintando con la máscara de la compañía mientras se escribe, con otro prefijo quedan los dígitos (hasta 15 contando el prefijo) y se repinta si cambia el prefijo. `PhoneInput` lee el campo `countryCallingCode` del mismo formulario (`countryField?` para otro nombre). Al guardar: `normalizePhoneFor(valor, prefijo)` + `callingCodeDigits(prefijo)`. |
| `DateField` / `DateInput` (formularios) | **Toda fecha se captura con este control** (ya no `<input type="date">`). `value` y `onChange` son ISO `YYYY-MM-DD` ('' = vacía). Al entrar se abre solo el calendario (portal fijo, no lo recorta ningún panel; no se abre cuando el foco lo pone la pantalla con `focusQuietly`, como el `Modal` al abrirse) y se puede escribir (se cierra al elegir un día, al completar la fecha escribiéndola o borrarla entera —si quedó a medias o fuera de los límites sigue abierto—, con Esc o Tab, al tocar afuera y cuando el foco pasa a otro campo, p. ej. con «Siguiente» del teclado del teléfono); solo entran números y el campo los acomoda con el orden y separador de la compañía (`dateOrder`/`dateSeparator`); una fecha pegada se convierte al formato o se rechaza; una fecha fuera de `min`/`max` se entrega igual y se marca en rojo (el formulario pone su mensaje). Props: `min`, `max`, `disabled`, `readOnly`, `placeholder`, `title`, `autoOpen`, `onComplete`. Dentro de un `<Field>` use `<DateInput min max />`. Lógica pura en `kernel/format/dateInput.ts`. |
| `DateTimeField` / `DateTimeInput` | Fecha y hora `YYYY-MM-DDTHH:mm` (hora de la compañía): el `DateField` y, aparte, la hora (solo números; selector AM/PM con hora de 12). Al completar la fecha el cursor pasa a la hora. |
| `typeDate(user, el, iso)` / `shownDate(iso)` (`kernel/ui/typeDate.ts`) | Ayudas de **pruebas**: escribir una fecha ISO como la escribiría una persona (solo dígitos) y ver cómo se muestra (`10/21/2026` con Puerto Rico). |
| `PhoneListInput` (`value`, `onChange`, `id`) | Varios teléfonos en un solo texto (teléfonos extra de aviso): cada uno con prefijo + número (mismo control), se guarda cada uno como «+prefijo dígitos» separado por comas. Va suelto (no dentro de un `<Field>`). |
| `PhoneInput` + `formatPhone`/`formatPhoneInput`/`isValidPhone`/`normalizePhone`/`phonePlaceholder`/`phoneDigits` (`phone.ts`, reexporta `kernel/format/phone`) | `placeholder?` (por defecto la máscara con ceros) | teléfono con la máscara de la COMPAÑÍA (Región y formatos; Puerto Rico `(###) ###-####`) mientras se escribe, dentro de un `Field` (valor con máscara; vacío = ''). Valida con `useFormat().isValidPhone` (vacío o los dígitos de la máscara) en el esquema zod; al editar, `formatPhone` (alias viejo `normalizeStoredPhone`) muestra con máscara un valor con los dígitos exactos; al guardar, `normalizePhone` deja solo los dígitos (si no calza, tal cual). Ejemplo: Proveedores |
| `Tabs<K>` | `tabs: {key,label}[]`, `value`, `onChange`, `label?` | pestañas de una ficha (`.seg`, `role="tablist"`) |
| `SignaturePad` (Lote 223; `signaturePad.css`) | `value: SignatureStroke[]` (trazos; `[]` = sin firma), `onChange(strokes)` (al terminar cada trazo, no en cada movimiento), `label` (ya traducido), `clearLabel?` (por omisión `ui.signature.clear` «Borrar firma»), `required?`, `disabled?`, `invalid?`, `describedBy?`, `id?` | cuadro para **dibujar una firma** con el dedo, el lápiz o el ratón (Pointer Events, `touch-action:none`): SVG `role="img"` con nombre «Firma…: sin firma / firmado», línea base punteada, tinta `--text` sobre `--panel-2` (claro y oscuro), proporción 5 : 2 a todo el ancho del contenedor (cabe a 360 px), estado en vivo (`aria-live`) y botón de texto «Borrar firma». Controlado: guarde los trazos en la pantalla. `const [s, setS] = useState<SignatureStroke[]>([])` → `<SignaturePad label={t('…signature')} value={s} onChange={setS} required />` → al guardar `if (hasInk(s)) upload(await signatureToPng(s))` |
| `signature.ts` (Lote 223; en el barril) | `SignaturePoint`, `SignatureStroke`, `SIGNATURE_WIDTH` × `SIGNATURE_HEIGHT` (lienzo lógico 600 × 240), `SIGNATURE_MIN_INK` (12), `toSignaturePoint(clientX, clientY, rect)`, `strokePath(stroke)` (atributo `d`), `inkLength(strokes)`, `hasInk(strokes)` (¿hay firma? un toque suelto no cuenta), `signatureSvg(strokes, ink?, paper?)`, `signatureToPng(strokes)` → `Promise<Blob>` PNG negro sobre blanco (lo que acepta el servidor; usa `<canvas>`) | lógica de la firma dibujada, pura salvo `signatureToPng`. `hasInk(strokes) && form.append('file', await signatureToPng(strokes), 'firma.png')` |
| `EmptyState` | `title`, `body?`, `icon?`, `action?` | sin datos / sin resultados |
| `Spinner` | `label?`, `block?` (centrado) | carga (`role="status"`) |
| `toast` | `toast.success(msg)`, `toast.error(msg)`, `toast.info(msg)` | aviso abajo al centro (errores 6 s, resto 3.5 s). Se monta solo en `<body>` la primera vez; llamable desde `onSuccess` |
| `ClientPicker` | `value` (publicId \| null), `onChange(publicId, client)`, `includeInactive?` (por defecto false), `placeholder?`, `disabled?`, `invalid?`, `aria-label?`, `filterLabel?` (como filtro de una lista: se anota en la línea de filtros de las exportaciones) | combobox con buscador: `GET /api/v1/clients?search=&includeInactive=` (250 ms entre teclas; mantiene los resultados anteriores mientras busca), opciones "Code · Name" (marca "Inactivo"), teclado ↑/↓/Enter/Escape. Con un valor inicial pide `GET /api/v1/clients/{publicId}` para mostrar la etiqueta. Sin `clients.read`: "Su usuario no puede consultar clientes" (no saca de la pantalla) |
| `CategoryProductPicker` | `value: CategoryProductValue` (`{kind:'category', id}` \| `{kind:'product', publicId}` \| `null` = todos), `onChange(value, detail?)` (`detail.category`/`detail.product` = fila elegida), `categories` (árbol completo: `useProductCategories().data`), `categoriesLoading?`, `label?` (por defecto "Categoría o producto"), `id?`, `disabled?` | un solo combobox con buscador y dos secciones: 'Categorías' (árbol con sangría por nivel y "N productos" contando sus subcategorías —`categoryProductTotals`, como filtra el API—; el texto filtra por nombre o ruta) y 'Productos' (`GET /api/v1/products?search=&activeOnly=true&take=20`, 250 ms entre teclas, "SKU · Nombre"; sin texto no consulta). El valor se ve como píldora ("Categoría"/"Producto" + ruta o "SKU · Nombre", con elipsis) con ✕ para quitarlo; un producto que llega de fuera pide `GET /api/v1/products/{publicId}` para su etiqueta. Teclado ↑/↓ (recorre ambas secciones), Enter, Escape (cierra y devuelve el foco). A ≤ 480 px ocupa todo el ancho; por encima, su desplegable mide 340 px anclado a la izquierda, así que dale un contenedor de al menos 340 px (p. ej. `flex: 1 1 340px`) si un ancestro recorta con `overflow: hidden` (`.pal`). 403 de productos: aviso en su sección. Lógica pura en `categoryTree.ts`: `categoryTree(cats)` (aplanado padre→hijos con `level`; padre ausente = raíz), `filterCategoryTree`, `categoryLabel`, `isCategoryProductValue` (validar lo leído de localStorage), `sameCategoryProduct`, `categoryProductTotals(cats)` (id → productos del subárbol; `productCount` del DTO son solo los directos) |
| `useMediaQuery(q)`, `CARDS_QUERY` | | `true` mientras se cumpla la media query (`'(max-width: 720px)'` = modo tarjetas) |
| `useElementHeight(element)` (Lote 15) | `element: Element \| null` → `number` | alto en px (entero) del ELEMENTO (no de una ref: sirve para uno que se monta después o cambia), al día con `ResizeObserver`; 0 sin elemento o sin medir (jsdom). Para desplazar filas fijas: `const [el, setEl] = useState<HTMLDivElement \| null>(null); const h = useElementHeight(el)` → `<div ref={setEl}>…</div>` y `style={{ '--alto': `${h}px` } as CSSProperties}` |
| `useElementWidth(ref)` (Lote 13) | `ref: RefObject<Element \| null>` → `number` | ancho en px (entero) del elemento, al día con `ResizeObserver`; 0 sin medir (jsdom). La ref apunta a un elemento que se monta con el componente (no condicional). Para decidir por el ancho de un PANEL y no de la ventana: `const ref = useRef<HTMLDivElement>(null); const w = useElementWidth(ref)` → `<div ref={ref}><DataTable forceCards={w > 0 && w < 640} … /></div>` |
| `SplitPane` (Lote 13) | `storageKey` (estable; se guarda en localStorage `teikem.split.<storageKey>`), `defaultRatio?` (0.6), `minRatio?`/`maxRatio?` (0.35 / 0.75), `minPx?: [A, B]` ([420, 320]), `stackBelow?` (900: ventana ≤ ese ancho = una columna), `label?` (nombre accesible de la barra; por defecto `ui.split.resize` "Cambiar el ancho de los paneles"), `className?`, `children: [A, B]` | dos paneles lado a lado (grid `minmax(0, A) 10px minmax(0, 1fr)`, sin `overflow:hidden`: los desplegables salen) con una barra `role="separator"` (`aria-orientation="vertical"`, `aria-valuenow`/`min`/`max` en % del panel A, foco visible). Arrastre con Pointer Events + `setPointerCapture` (también con el dedo: `touch-action:none`), ←/→ 5 %, Home/End a los límites, Enter o doble clic = `defaultRatio` (quita lo guardado). Guarda al soltar y con cada tecla (localStorage en try/catch: si falla o lo guardado no es un número entre 0 y 1, vale el por defecto). La proporción se acota a `minRatio`/`maxRatio` y a que cada panel conserve `minPx`. Una sola columna sin barra (primero A, luego B) con la ventana ≤ `stackBelow` o si el contenedor no alcanza para `minPx[0] + minPx[1]` + la barra. Los hijos no se vuelven a montar al apilarse (el borrador de un formulario sobrevive). Puras en `splitRatio.ts`: `clampSplitRatio(r, anchoÚtil, minPx, min, max)`, `splitBounds`, `readSplitRatio(raw, def)`, `ratioFromPointer`, `splitStorageKey`. `<SplitPane storageKey="pickBatches"><CollectPanel /><PickBatchesPanel /></SplitPane>` |
| `SummaryBar` (Lote 14) | `items: SummaryItem[]` (`{ key?, label, value, tone?: 'in' \| 'out' \| 'money' \| 'muted', title? }`), `label?` (nombre accesible del grupo), `loading?` (cifras atenuadas y `aria-busy`), `aside?` (leyenda o aviso a la derecha) | franja `.burst` de la maqueta (`ledger()`): etiqueta pequeña en mayúsculas y el número en monoespaciada, separadas por una raya vertical; `in` = color de flujo, `out` = peligro. Envuelve en renglones a 360 px (dos por renglón bajo 480 px). La usan el Kárdex (Movimientos · Entradas/Salidas en movimientos y unidades · Internos; en Saldos además En mano y Disponible), Transferencias y ajustes y los descuadres. `<SummaryBar label={t('…label')} items={[{ label: 'Movimientos', value: 126 }, { label: 'Entradas (uds)', value: '+132', tone: 'in' }]} />` |
| `ListPager<T>` (Lote 13) | `page` (base 1), `pageSize`, `total` (0 = no se pinta), `onPage?` (‹ › si hay más de una página), `onPageSize?` (selector "Filas por página" 10/25/50/100 + el tamaño actual), `showRange?` (true), `exportColumns?: DataColumn<T>[]` + `exportRows?()` (Exportar Excel/CSV/PDF con las reglas de exportación de `DataTable`; toast si viene `truncated`), `exportFileName?` (por defecto el título del `Panel`), `exportChildren?` (exportación agrupada: filas hijas de cada fila, ver `exportChildren`), `onExport?(format)` + `exportCount?` (exportación propia) | el pie de `DataTable` (mismas clases `.dt-pager` y textos `ui.table.*`; `DataTable` lo usa para su propio pie) para listas que no son `DataTable`, p. ej. la lista maestra `.unrow` de Recibo paginada en el servidor. `PAGE_SIZE_OPTIONS`, `pageSizeOptions(size)` en `pageSize.ts`. `<ListPager page={page} pageSize={size} total={data?.total ?? 0} onPage={setPage} onPageSize={(n) => { setSize(n); setPage(1) }} exportColumns={cols} exportRows={() => exportReceipts(query)} />` |

**Orden y paginación de `DataTable`**
- Toda columna que muestre un dato lleva `sortValue` (o `sortable` con orden del servidor); solo se quedan sin orden las
  columnas sin dato propio (acciones, casillas de selección). Columna compuesta ("Cliente · Ciudad") → el campo principal;
  chip de estatus → la etiqueta (`status ?? statusCode`), nunca el color.
- **Pie de toda tabla** (con filas): rango y total ("1–25 de 551", también con una sola página), selector "Filas por página"
  (10/25/50/100; el `pageSize` inicial se agrega si no es uno de ellos), botón Exportar (Excel/CSV/PDF, nota "Filas: N" con lo
  que saldrá en el archivo) y ‹ › solo si hay más de una página. Envuelve en renglones a 360 px (sin scroll horizontal).
- Lista completa (la mayoría de endpoints de catálogo): no pases `onSort` ni `onPage`; DataTable ordena con `sortValue` (orden
  natural: `A-2` antes que `A-10`) y **pagina sola** (tamaño inicial `pageSize ?? 25`, cambiable con el selector; al cambiarlo
  vuelve a la página 1). Pasa `rows` memorizadas (`useMemo`): una lista nueva vuelve a la página 1. Exporta todas las filas
  cargadas en el orden actual, no solo la página visible.
- `pagination={false}` (todas las filas, sin rango ni selector; Exportar sigue si `exportable`) solo cuando paginar esconde o
  rompe algo: filas con controles editables y estado propio (p. ej. la rejilla de captura de Recibo o de Recolección: al
  cambiar de página se perdería lo escrito), o tablas con su propia carga incremental ("Ver más" de la Actividad reciente). Agrega
  `exportable={false}` en tablas de apoyo dentro de un `Modal` donde el archivo no tenga sentido. Si no, deja la paginación.
- Servidor (endpoints con `skip/take` y `total`): controla `sort`/`onSort`, `page`/`onPage` y el tamaño (`pageSize` +
  `onPageSize`, que vuelve a la página 1), pasa `total`, y pon todo en la clave de la consulta (`placeholderData:
  keepPreviousData` evita el parpadeo). `onSort` recibe `{ id, desc }` (id de la columna). Sin `onPageSize` no hay selector.
  Pasa `exportRows` para que Exportar saque **todo lo filtrado** (no solo la página que llegó): el mismo `query` con
  `fetchAllPages`; si el orden es local (sin `onSort`), DataTable reordena lo exportado como la tabla. En el almacén ya
  existen `exportProducts(query)`, `exportInventoryBalances`, `exportInventoryTransactions`, `exportReceipts` (y `exportReceiptsWithLines`: con `includeLines=true`, para la exportación agrupada),
  `exportWarehouseTasks`, `exportPickBatches`, `exportPurchaseOrders` (`features/warehouse/api.ts`) y `exportOrders` (`features/orders/api.ts`).
  ```tsx
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const query = useMemo(() => ({ ...filtros, skip: (page - 1) * pageSize, take: pageSize }), [filtros, page, pageSize])
  const { data } = useQuery({ queryKey: ['/api/v1/audit/changes', query], queryFn: () => unwrap(api.GET('/api/v1/audit/changes', { params: { query } })), placeholderData: keepPreviousData })
  <DataTable columns={cols} rows={data?.items ?? NO_ROWS} rowKey={(r) => r.id!} page={page} pageSize={pageSize} total={data?.total ?? 0}
    onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1) }}
    exportRows={() => fetchAllPages((skip, take) => unwrap(api.GET('/api/v1/audit/changes', { params: { query: { ...query, skip, take } } })))} />
  ```

**Encabezado de las exportaciones y línea de filtros** (pedido del dueño del producto, 2026-09-30; `FilterScope.tsx`,
`filterScopeContext.ts`, `filterRegistry.ts`, `exportTable.ts`)
- Todo PDF de tabla (`DataTable`/`ListPager`, también el agrupado de `exportChildren`) y todo Excel llevan arriba, en este
  orden: **compañía activa** → título → "Generado el …" → **oración de filtros** (misma letra que la fecha; parte renglón
  si es larga). El Excel pone cada una en su fila (columna A), una fila en blanco y luego la tabla (autofiltro en la fila
  de encabezados; SheetJS comunidad no escribe negrita ni paneles inmovilizados). **El CSV no cambia** (solo la tabla).
- Nadie lo pasa a mano: el shell envuelve la pantalla en `<ExportCompanyProvider company={me?.tenantName}>` +
  `<FilterScope>`, y `DataTable`/`ListPager` leen `useExportHeading()` al exportar (van a `exportTable` como `company` y
  `filters`).
- La oración la arman los **controles de filtro del kit**, que se anotan solos en el `FilterScope` más cercano mientras
  están montados y SOLO con un valor distinto de vacío/"Todos": `SelectFilter` (etiqueta de la opción), `SearchSelect`
  (etiquetas elegidas; más de 4 → "A, B, C, D y 3 más"), `DateRangeFilter` ("del 01/09/2026 al 30/09/2026", "desde …",
  "hasta …"; en inglés mes/día), `QBox` ('Buscar "texto"'), y en el almacén `TextFilter`, `ToggleFilter` (encendido = solo
  su etiqueta), `ProductMultiFilter` (SKU), `BinMultiFilter`, `OwnerFilter`, `OrderNumberFilter`; `WarehousePicker` y
  `ClientPicker` solo con `filterLabel="Almacén"` (sin él —formularios— no se anotan). Un valor "Código · Nombre" se
  escribe "Código (Nombre)" (`filterItemText`): el " · " separa filtros. Orden = el del documento (el `.f` de cada control).
  Resultado: `Filtros: Almacén ALM-01 (Almacén principal) · Estatus Recibiendo · Creado del 01/09/2026 al 30/09/2026`.
- Barra sin nada elegido → **"Sin filtros"**; tabla sin controles de filtro en su ámbito o dentro de un `Modal` (que pone
  `<FilterScope off>`) → **sin línea**. `SearchMultiSelect` (sin etiqueta, de formularios) no se anota.
- Un filtro hecho a mano (sin esos controles) se anota con `useRegisterFilter(label, valorLegible | null, ref?, enabled?)`
  (`''` = solo la etiqueta; `ref` = su elemento, para el orden):
  ```tsx
  const ref = useRef<HTMLLabelElement>(null)
  useRegisterFilter(t('…includeSuspended'), includeSuspended ? '' : null, ref)
  <label className="sw" ref={ref}>…</label>
  ```
- `<FilterScope>` propio para una zona cuyas tablas NO dependen de la barra de la pantalla (detalle de un maestro-detalle,
  un panel con sus propios filtros): dentro, solo cuentan sus controles. `<FilterScope off>` = no se anota nada dentro
  (p. ej. un filtro que la pestaña no aplica, `.f-na` del Kárdex).
  ```tsx
  <div className="rcp-side"><FilterScope><ReceiptDetailPanel publicId={id} … /></FilterScope></div>
  ```
- Lote F14: `useAppliedFilters()` → `() => AppliedFilter[]` (`{ label, value }` de los controles con valor del ámbito, leídos al
  llamar la función, en el orden de la barra; sin ámbito `[]`): el recuadro "Filtros aplicados" de un reporte de marca con
  exactamente lo que filtra la pantalla (lo usa `BinBarcodeReportButton`).
  ```tsx
  const applied = useAppliedFilters()
  run={() => downloadBarcodeReportPdf({ ...spec, filters: [...extra, ...applied()] })}
  ```
- Puras: `createFilterRegistry`, `joinFilterValues(values, t)`, `filterItemText`, `dateRangeFilterText(range, lang, t)`,
  `formatFilterDate`, `textFilterValue`, `filtersSentence(snapshot, t)` (`filterRegistry.ts`); `exportHeadingLines`,
  `exportGeneratedText`, `xlsxSheetRows`, `buildXlsxWorkbook(XLSX, data, heading)`, `renderTablePdf(data, heading)`,
  `drawPdfHeading(doc, heading, x, y, ancho)` (`exportTable.ts`). Textos en `ui.filters.applied.*`. Los reportes de marca
  (`reportPdf.ts`) siguen con su propio recuadro "Filtros aplicados".

## Almacén (`src/features/warehouse`, Lote F6)
No es núcleo, pero lo comparten todas las pantallas del almacén, de compras, del cruce de muelle y la consulta de órdenes.
- `api.ts`: un hook por lectura con clave `[ruta, params]` (`useWarehouses(query?)`, `useWarehouse(publicId)`,
  `useWarehouseZones/Bins/Docks(publicId, query?)`, `useProducts`, `useProduct`, `useProductInventoryKpis()` (KPIs de
  'Productos e inventario': `{ activeSkus, totalUnits, belowMin, serial, serialMissing }`, todos con `take=1`, ver abajo),
  `useProductBrands(search?)` (Lote 12: `GET /products/brands` → `string[]` de marcas del tenant; lo invalidan alta y edición de
  producto), `useProductLots/Serials`, `useProductCategories`,
  `useInventoryBalances`, `useInventoryTransactions`, `useInventoryReconciliation`, `useLotGenealogy`, `useSerialTrace`, `useAsns`,
  `useReceipts`, `useReceipt` (Lote 13: `useCreateReceipt`, `useUpdateReceiptHeader` —PATCH del encabezado—,
  `useSaveReceiptLine` y `useConfirmReceipt` dejan en caché la ficha que devuelve el API e invalidan la lista; Lote 16:
  `useReceiptTargetSuggestions(publicId, lineId, take = 3, options?)` —`GET /receipts/{id}/lines/{lineId}/target-suggestions`,
  `ReceiptTargetSuggestionDto[]` (las que caben primero; `fits=false` al final), caché 30 s, la invalidan el guardado de líneas,
  el encabezado y "usar sugeridas"— y `useApplyReceiptTargetSuggestions()` → `mutateAsync({ publicId, body: { rowVersion } })`
  → `{ receipt, assigned, withoutSuggestion }` con la ficha en caché), `useWarehouseTasks`, `usePutawaySuggestions`, `useCycleCounts`, `useCycleCount(id, query?)` (Lote 14: las escrituras de
  `useCycleCountAction` dejan en caché la ficha devuelta bajo `[…, { id }]`), `useCycleCountsPage(query)` (Lote 14:
  `GET /cycle-counts/page`, con `total`), `useChangesPreview(query)` y `useCreateCountsFromChanges()` ("lo cambiado"),
  `exportCycleCounts(query)`,
  `usePickBatches`, `usePickBatch`, `useSuppliers`, `usePurchaseOrders`, `usePurchaseOrder`, `usePurchaseOrderShortages`,
  `usePurchaseOrderShortageLines`, `useDockAppointments`, `useCrossDockPlans`, `useCrossDockPlan`, `useCrossDockCandidates`,
  `useOrderLookup`; la lista y la ficha de órdenes viven en `features/orders/api.ts`: `useOrders`, `useOrder`, `exportOrders`, ver «Órdenes»). `query` es el tipo del esquema (`GetQuery<'/api/v1/…'>`); el último
  argumento `{ enabled?, handleAccessDenied? }`. Las listas paginadas usan `keepPreviousData`. Escrituras: `useCreateX`/`useUpdateX`
  o un hook de acciones con unión discriminada por `action` (`useSaveWarehouseZone`, `useWarehouseTaskAction`, `useCycleCountAction`,
  `usePurchaseOrderAction`, `useCrossDockAction`…); cada una invalida por prefijo su lista, su ficha y, si mueve inventario,
  saldos/Kárdex/existencias (`warehouseKeys` tiene los prefijos; Lote 14: también el resumen del Kárdex, los descuadres y el
  estado de la conciliación). Lote 14: `useKardexSummary(query)` (`GET /inventory/transactions/summary`, mismos filtros que la
  lista → `{ movements, inCount, inQty, outCount, outQty, internalCount }`), `useInventoryTransaction(id)` (detalle, 404
  'Movimiento no encontrado.'), `useInventoryOwners()` ("Propio" con `isOwn` + clientes dueños), `useBinSearch(query)`
  (posiciones entre almacenes), `useInventoryDiscrepancies(query)` (paginado, `openCount`), `useInventoryDiscrepancy(publicId)`,
  `useResolveDiscrepancy()` → `mutateAsync({ publicId, body: { action: 'REBUILD_BALANCE' | 'DISMISS', notes, rowVersion } })`,
  `useRunReconciliation()` (`POST /inventory/reconciliation/run`, `{ productPublicIds? }` ≤ 200), `useReconciliationStatus({
  refetchInterval? })` y `exportInventoryDiscrepancies(query)`. `warehouseLabel` ("Code · Name"), `binLabel` ("Código · Zona")
  y `productLabel` ("SKU · Nombre").
- `pickers.tsx`: todos son combobox como `ClientPicker` (↑/↓/Enter/Escape, ✕ para quitar, clic para reabrir) y se pueden llenar
  con un **lector de código de barras**: el código completo + Enter elige la opción cuyo código es exactamente ese (sin
  mayúsculas ni acentos), aunque otra esté resaltada. Lógica pura en `pickerMatch.ts` (`foldText`, `exactCodeMatch`,
  `filterWarehouses`, `orderBins`).
  - `WarehousePicker` (almacenes activos, `GET /api/v1/warehouses?includeInactive=false` sin `search`: filtra EN EL CLIENTE
    por código o nombre, subcadena; la coincidencia exacta de código va primero; `value` publicId, `onChange(publicId, dto)`,
    `placeholder?` —texto sin valor; `null` = no se ofrece quitar—; conserva con su etiqueta un valor inactivo pidiendo su ficha;
    `filterLabel?` —usado como filtro de una lista: se anota en la línea de filtros de las exportaciones con esa etiqueta—).
  - `ProductPicker` (`GET /api/v1/products?search=&activeOnly=true`, 250 ms entre teclas, "SKU · Nombre", marca el dueño
    cliente; `ownOnly?`, `ownerClientPublicId?`, `warehousePublicId?`, `onlyAvailable?`, `includeInactive?` (omite `activeOnly`
    y marca "Inactivo"); `onChange(publicId, fila)` con `trackingTypeCode`).
  - `BinPicker` (posiciones de un almacén: `GET /api/v1/warehouses/{publicId}/bins?search=&includeInactive=false&take=50`
    —listado paginado desde el Lote 1—, 250 ms entre teclas —el API compara código de posición, zona, pasillo, rack, nivel y
    posición—, "Código · Zona"). Props: `warehousePublicId` (vacío = deshabilitado con "Elija primero un almacén"; al
    cambiarlo quita el valor con `onChange(null, null)`), `value` (id de la posición, `number | null`), `onChange(binId, fila)`,
    `zoneTypeCodes?` (p. ej. `['STAGING','CROSSDOCK']`: pide las zonas del almacén y manda sus ids como `zoneIds`; ninguna zona
    de esos tipos = sin opciones), `excludeZoneTypeCodes?` (Lote 16: lo contrario —SIN las posiciones de zonas de esos tipos,
    p. ej. la posición destino de un recibo directo, `TARGET_EXCLUDED_ZONE_TYPES` = `['STAGING','CROSSDOCK']`—: manda como
    `zoneIds` las zonas de los DEMÁS tipos (las sin tipo cuentan como permitidas) y filtra también en el cliente; si el almacén
    no tiene zonas de esos tipos no manda `zoneIds`; se combina con `zoneTypeCodes`), `onlyWithStock?`, `suggestedBinIds?` (se piden aparte con `binIds` —mismo texto y filtros—
    y van primero con la marca "Sugerida"), `placeholder?` (p. ej. "Staging por defecto" cuando vacío = lo decide el
    servidor), `disabled?`, `invalid?`, `required?`, `aria-*`, `onBlur?`. Si el lector manda Enter antes de la pausa de
    250 ms, busca de inmediato y elige al llegar la respuesta (código exacto, o el único resultado). Un valor que no está en
    la lista (posición dada de baja, o fuera de la primera página) se muestra pidiéndolo por id (`binIds=<id>`,
    `includeInactive=true`, `take=1`).
    **Lista dada** (`options?: BinPickerOption[]` —`{ id, code?, zoneCode?, zoneTypeCode?, hint? }`—, `optionsLoading?`): cuando
    las posiciones válidas dependen de otra cosa que el API de posiciones no filtra (p. ej. **dónde tiene disponible un
    producto**), quien llama las arma de los saldos (`useInventoryBalances`) y el selector NO consulta el listado: filtra esa
    lista en el cliente por código o zona (Enter con el código exacto la elige al instante), la ofrece en ese orden (exacta y
    `suggestedBinIds` primero) con su pista ("PISO · PISO · 2 disp.", `ui.binPicker.available`) y **quita solo** un valor que
    ya no está en ella (`onChange(null, null)`: cambió el producto o el lote), salvo mientras `optionsLoading` ("Cargando…").
    `options` ausente = listado del API de siempre (p. ej. subir inventario o destino de una transferencia: cualquier posición).
    Sin el dato que la decide, deshabilítelo con `disabled` y `placeholder={t('ui.binPicker.pickProductFirst')}`.
    ```tsx
    const options = fefoBinOptions(stock, lot).map((b) => ({ id: b.binId, code: b.binCode, zoneCode: b.zoneCode, hint: t('ui.binPicker.available', { qty: formatNumber(b.qtyAvailable, lang) }) }))
    <BinPickerInput warehousePublicId={wh} options={options} optionsLoading={loading} suggestedBinIds={options.slice(0, 1).map((o) => o.id)}
      disabled={!productPublicId} placeholder={productPublicId ? t('warehouse.pickBatches.fefo') : t('ui.binPicker.pickProductFirst')} />
    ```
    Destino de un recibo directo (Lote 16), controlado y con las sugeridas del API primero:
    ```tsx
    <BinPicker warehousePublicId={header.warehousePublicId} value={row.targetBinId} onChange={(_id, bin) => state.pickTarget(row.key, bin)}
      excludeZoneTypeCodes={TARGET_EXCLUDED_ZONE_TYPES} suggestedBinIds={suggestions.map((s) => s.binId)} aria-label={t('…targetOf', { n })} />
    ```
    Listado paginado `{ total, skip, take, items }` (take por defecto 100, máx. 200): quien necesite TODAS las posiciones (el
    selector de posiciones del alta de un conteo) las lee con `fetchAllPages` y filtros de servidor (`zoneIds`); nunca asumas
    que una sola llamada trae el almacén completo.
  Dentro de un `Field`: `WarehousePickerInput` (valor publicId o null), `ProductPickerInput` (`onPicked?(fila)` para condicionar
  lote/series) y `BinPickerInput` (mismas props que `BinPicker` salvo value/onChange —también `excludeZoneTypeCodes`—, + `onPicked?(fila)`; el valor del
  formulario es el id **como texto** —`''` = ninguna—, igual que un `Select`: el request hace `Number(v.binId)`):
  ```tsx
  const warehousePublicId = useWatch({ control: form.control, name: 'warehousePublicId' })
  <Field name="warehousePublicId" label={t('…warehouse')} required><WarehousePickerInput /></Field>
  <Field name="binId" label={t('…bin')} required><BinPickerInput warehousePublicId={warehousePublicId} /></Field>
  ```
  Sin acceso (403) muestran un aviso y no sacan de la pantalla. `ProductMultiFilter` (`label`, `value: ProductFilterItem[]`,
  `onChange`, `includeInactive?`): filtro "Producto" (multi-select buscable) de listas —Saldos, Kárdex, Recibos, Recolecciones— que
  busca en el API por SKU o nombre y pinta una píldora por producto elegido (recortada con elipsis: un SKU de 60 caracteres no
  desborda a 360 px). En listas de historial (Kárdex, Recibos, Recolecciones) va con `includeInactive` para poder filtrar
  productos dados de baja.
  Lote 14: `BinMultiFilter` (`label`, `value: BinFilterItem[]` —`{ id, label }` de `kardexView.ts`—, `onChange`,
  `warehousePublicIds?` —acota la búsqueda—, `includeInactive?`): filtro "Posición" que busca ENTRE almacenes
  (`GET /api/v1/warehouses/bins/search?search=&warehousePublicIds=&take=50`, 250 ms entre teclas, opciones "Código · Zona ·
  Almacén", marca "Inactiva"); una píldora por posición con ✕; Enter con el código exacto la elige aunque la búsqueda no haya
  llegado (lector de código de barras). `OwnerFilter` (`label`, `value: string[]`, `onChange`): "Dueño" (`SearchSelect` sobre
  `useInventoryOwners`: "Propio" = `OWN_OWNER` ('OWN'), los clientes por `clientPublicId`); la consulta la arma `ownerQuery`
  (`ownerClientPublicIds` + `includeOwn`).
  ```tsx
  <BinMultiFilter label={t('…bin')} value={bins} onChange={setBins} warehousePublicIds={warehouses} includeInactive />
  <OwnerFilter label={t('…owner')} value={owners} onChange={setOwners} />
  const q = { ...ownerQuery(owners), binIds: bins.map((b) => b.id) }
  ```
  `isAccessDenied(error)` (`accessDenied.ts`) para avisar junto a un campo cuando una consulta secundaria da 403.
  `problemText(err)` (`problemText.ts`, Lote 14): texto de un error del API para mostrarlo tal cual fuera de un `Form` (los
  mensajes por campo de un 400 o el título de un 404/409/422).
- Ubicaciones (`/warehouse/locations`, `LocationsScreen`; maqueta `ubicaciones()`): almacén arriba (`?warehouse=<publicId>`;
  sin él, el primero activo), "Asignar cupo" (`BinCapacityModal`) y "Nueva posición" (ambos `warehouse.manage`); río con un recuadro por zona (`.river`/`.node`/`.pipe` de
  `analytics/pulse.css` dentro de un contenedor `.pulse`) con lo ocupado vs. la capacidad de la zona (`capacityQty` y
  `qtyOnHandInCapacityBins` de `WarehouseZoneDto`: Σ cupo de sus posiciones y su existencia), "N posiciones sin cupo" si hay
  posiciones sin cupo y, si ninguna tiene cupo, la existencia total "sin cupo configurado" (nunca un % inventado). Cada
  recuadro es un botón (`.loc-node`, `aria-pressed`, activo `.on`) que filtra la tabla por su zona: `?zone=<id>` (lo lee
  también el filtro Zona; otro clic o "Limpiar" lo quita). Sin barras de 7 días (no hay historial diario). Filtros al
  servidor: Zona (`zoneIds`), Tipo (→ ids de las zonas de ese tipo), Producto (`ProductMultiFilter` → `productPublicIds`) y
  Estatus (`occupancy`: EMPTY/PARTIAL/FULL/NO_CAPACITY); tabla paginada en el servidor (Exportar = todo lo filtrado con
  `fetchAllPages`) con Posición, Zona, Cantidad, Producto (nombre si hay uno, "N productos" si varios), Cupo, Ocupación
  (barra con el % real si hay cupo) y Estatus (Vacía/Parcial/Llena/Sin cupo). Lote F14: "Códigos de barras" (`BinBarcodeReportButton`, `inventory.view`) en la
  cabecera del panel de la tabla, con la misma consulta que la tabla y Exportar. Lógica pura en `locations.ts`
  (`zoneCapacities`, `binOccupancy`, `binFillPct`, `binProductCell`, `toggleZoneSelection`, `parseZoneParam`,
  `buildBinListQuery`). Filtro **Pasillo** (`aisle`, texto con retardo de 300 ms) además de Posición.
  **Informe "Productos por posición"** (servidor: `GET .../bin-products`; reemplaza a las "hojas de posición" del Lote F15, que se quitaron;
  manual `frontend/f15-productos-por-posicion.md`): casilla **Elegir** por fila (primera columna, `exportable: false`; la selección es un
  `Map` id → código que sobrevive a páginas y filtros del mismo almacén) con "Seleccionar todas las de la página" (indeterminada si hay
  algunas), "N marcadas" y "Quitar marcas"; y "Productos por posición" junto a "Códigos de barras" (`inventory.view`): PDF con UNA posición
  por página y el código de barras de cada producto que tiene (hasta 10 por página), para escanear desde el papel en un rack alto. Sin
  estado: no marca nada ni avisa de nada.
  | Pieza | Props / firma | Uso |
  |---|---|---|
  | `BinProductsModal` (`BinProductsPanel.tsx`) | `open`, `onClose`, `warehousePublicId`, `warehouse`, `query` (la de la tabla sin skip/take, con `search` y `aisle`; null = imposible), `initialScope`, `counts: { filter, selected }`, `selectedIds` | qué imprimir (radios: filtro actual / marcadas), "Incluir posiciones vacías" y "Generar PDF"; mientras lee se puede cancelar |
  Puras en `binProducts.ts`: `BIN_PRODUCTS_PERMISSION`, `binProductsSources(scope, query, ids)` (marcadas en tandas de 200 `binIds`),
  `binDetails`, `toSheetBin`, `earliestUtc` y el flujo **`printBinProducts(deps, args)`** (lee de a `BIN_PRODUCTS_PAGE_SIZE` = 200 con
  `skip`; más de 500 → `tooMany` sin generar; ordena por código natural; descarga; cancelar o un error no descarga nada; resultados
  `tooMany | nothing | cancelled | printed`). API: `fetchBinProducts(publicId, query, signal?)` y los tipos `BinProductsPageDto`,
  `BinProductsDto`, `BinProductsQuery` (`api.ts`). El PDF lo arma `kernel/ui/binSheetPdf.ts` (`downloadBinSheetsPdf`). Estilos
  `.loc-selbar`/`.loc-select` y `.bs-*` (modal) en `warehouse.css`.
  ```tsx
  {products && <BinProductsModal open initialScope={products} query={query} counts={counts} selectedIds={ids} warehousePublicId={id} warehouse={w} onClose={() => setProducts(null)} />}
  ```
  **Lote F16 — etiquetas de posición** (solo web; manual `frontend/f16-etiquetas-de-posicion.md`): botón **Etiquetas de posición** junto a
  "Productos por posición" (`inventory.view`, el del reporte de códigos de posiciones). Modal: filtro actual (la consulta de la tabla con TODOS
  sus filtros y el buscador) o marcadas (las casillas, que NO se quitan al imprimir), tamaño 4×2 / 4×4 / 4×6 con su silueta y cm,
  orientación Automática / Girar 90° (los dos se recuerdan en localStorage `teikem.binLabels.size`/`.orientation`). Sin estado: solo lee el listado de
  posiciones.
  | Pieza | Props / firma | Uso |
  |---|---|---|
  | `BinLabelsButton` (`BinLabelsPanel.tsx`) | `onOpen()` | botón con `<Can perm="inventory.view">` |
  | `BinLabelsModal` | `open`, `onClose`, `warehousePublicId`, `warehouse`, `query` (la de la tabla sin skip/take; null = imposible), `initialScope: 'filter' \| 'selected'`, `counts: { filter, selected }`, `selectedIds` | qué imprimir, tamaño, orientación, tope `BIN_LABELS_MAX` (500), progreso, Cancelar (mientras lee) y "Generar PDF" con `printBinLabels`; si hay etiquetas sin código se queda abierto con la lista y "Listo" |
  Puras en `binLabels.ts`: `BIN_LABELS_PERMISSION`, `BIN_LABELS_PAGE_SIZE` (200), `BIN_LABELS_MAX`, `binLabelsSources(scope, query, ids)`
  (marcadas en tandas de 200 `binIds`), `labelDetails(bin, códigoAlmacén, t)` (almacén + `sheetDetails`), `toLabelBin`, `parseLabelSize`,
  `parseLabelOrientation`, `printedLabelsSummary` y el flujo **`printBinLabels({ fetchPage, download, signal?, onProgress? }, args)`** (lee
  `GET .../bins` de a 200 con `skip`; más de 500 → `tooMany` sin generar; orden natural; descarga; resultados `tooMany | nothing |
  cancelled | printed { labels, withoutCode, notices }`). API: `fetchWarehouseBins(publicId, query, signal?)` (`api.ts`). Estilos `.bl-*` en `warehouse.css`.
  ```tsx
  <BinLabelsButton onOpen={() => setLabels(selected.size > 0 ? 'selected' : 'filter')} />
  {labels && <BinLabelsModal open initialScope={labels} query={query} counts={{ filter: total, selected: ids.length }} selectedIds={ids} warehousePublicId={id} warehouse={w} onClose={() => setLabels(null)} />}
  ```
- `BinModal` (`BinModal.tsx`): alta/edición de una posición, compartido por la ficha del almacén (pestaña Posiciones) y
  Ubicaciones. Props `publicId` (almacén), `zones` (las del almacén; el alta ofrece solo las activas, en un `ComboSelect` con
  buscador "Código · Nombre" y el tipo como `hint`: `zoneOptions` de `warehouseFilters.ts`), `bin` (`null` = alta), `open`,
  `onClose`; guarda con `useSaveWarehouseBin` (invalida posiciones, zonas y almacenes). "Cupo máximo" (`maxCapacityQty`,
  entero > 0, opcional; en edición, vaciarlo manda `clearMaxCapacity`). Muéstralo dentro de `<Can perm="warehouse.manage">`.
  `ReadOnlyField` (mismo archivo) = campo inmutable o derivado (código, zona, estado, país), con su `<label htmlFor>`.
  ```tsx
  <Can perm="warehouse.manage"><button className="btn flow" onClick={() => setOpen(true)}>{t('warehouse.bins.new')}</button></Can>
  <BinModal publicId={warehousePublicId} zones={zones} bin={null} open={open} onClose={() => setOpen(false)} />
  ```
- `BinCapacityModal` (`BinCapacityModal.tsx`, Lote 11): "Asignar cupo", cupo máximo EN BLOQUE (`POST /warehouses/{publicId}/bins/
  capacity`, `warehouse.manage`). Props `publicId` (almacén), `open`, `onClose`, `initial?: BinCapacityInitial` (`zoneIds`,
  `aisle`, `rack`, `level`, `position` ya elegidos en la pantalla; se leen al abrir y las zonas ajenas se descartan). Pide sus
  propias zonas activas. Alcance: Zona (`SearchSelect`), Pasillo/Rack/Nivel/Posición ("contiene"), "Solo posiciones sin cupo"
  (`onlyWithoutCapacity`; deshabilitada al quitar) y "Todo el almacén" (solo visible sin filtros → `allBins: true`); siempre
  solo activas. Acción por radio, exactamente una: "Cupo máximo" (entero > 0 → `maxCapacityQty`) o "Quitar cupo" (`clear`).
  Vista previa en vivo (300 ms) "Se aplicará a N posiciones" con `useBinCapacityPreview` (0 → aplicar deshabilitado); más de
  100 posiciones o "Todo el almacén" → `ConfirmDialog`. Al aplicar, toast "Cupo aplicado a {changed} de {matched} posiciones" y
  cierra; los errores del API quedan en el modal (título arriba, el de `maxCapacityQty` bajo el campo). Lo usan Posiciones
  (zona de `?zone=`) y la pestaña Posiciones de la ficha (Zona + textos de ubicación del filtro). Muéstralo dentro de `<Can>`:
  ```tsx
  <Can perm="warehouse.manage"><button className="btn" onClick={() => setOpen(true)}>{t('warehouse.binCapacity.open')}</button></Can>
  <BinCapacityModal publicId={warehousePublicId} open={open} onClose={() => setOpen(false)} initial={{ zoneIds: ['3'] }} />
  ```
  Hooks (`api.ts`): `useSetBinsCapacity()` → `mutateAsync({ publicId, body })` → `{ matched, changed }` (invalida posiciones,
  zonas y almacenes); `useBinCapacityPreview(publicId, scope, zones, zonesLoading)` → `{ count, exact, loading, error }`: `GET
  .../bins?take=1` con los mismos filtros (`total` = `matched`); como el GET no tiene `onlyWithoutCapacity`, con esa casilla y
  sin texto suma `binsWithoutCapacity` de las zonas, y con texto cuenta las posiciones sin cupo del listado si son ≤ 1000
  (si no, `exact: false` = el total es un tope, "como máximo N"). Lógica pura en `binCapacity.ts` (`capacityPreviewQuery`,
  `capacityRequestBody`, `scopeReady`, `sendsAllBins`, `parseCapacityQty`, `needsCapacityConfirmation`, `zonesWithoutCapacity`).
- `ZoneModal` (`ZoneModal.tsx`, Lote 1): alta/edición de una zona (`publicId`, `zone` —null = alta—, `open`, `onClose`), la
  comparten la lista de almacenes y la pestaña Zonas de la ficha. Código editable también al editar (obligatorio, formato de
  código; el 409 'Ya existe una zona con ese código en el almacén.' se pone bajo el campo), Nombre y Tipo (`ComboSelectInput`
  sobre `useLookups('ZoneType')`; en edición, quitarlo manda `zoneType: ''` = sin tipo).
  `<ZoneModal publicId={w.publicId} zone={editing} open={editing !== null} onClose={() => setEditing(null)} />`
- `PostalLocalityPicker` (`PostalLocalityPicker.tsx`, Lote 1): Ciudad y código postal del almacén en UN combobox sobre
  `usePostalLocalities(search)` (`GET /api/v1/postal-localities?search=&take=30`: catálogo USPS de EE. UU. y PR —PR primero—
  por ciudad postal, municipio o prefijo de ZIP; 250 ms entre teclas; 403 = aviso sin sacar de la pantalla); opciones
  `localityOptionLabel` ("00952 · SABANA SECA (Toa Baja), PR": municipio solo si difiere de la ciudad postal; fuera de PR
  " · País": "10001 · NEW YORK, NY · Estados Unidos"); Enter con un ZIP completo lo elige. El campo muestra "Ciudad · ZIP" con
  lo guardado (aunque no venga del catálogo). Props `city`, `postalCode`, `onChange(localidad | null)`, `placeholder?`,
  `disabled?`, `invalid?`, `aria-*`. En un formulario: `<Field name="city">` + `PostalLocalityPickerInput` (`fields?` = nombres
  de `postalCode`/`state`/`country` si no son esos): al elegir pone Ciudad = `localityCity` (el municipio con acentos, o la
  ciudad postal) y llena ZIP, Estado y País (`countryCode` del lookup `Country`) con `setValue`; ✕ vacía ciudad, ZIP y
  estado. `DerivedLocalityFields` pinta Estado y País (etiqueta del catálogo) de solo lectura.
  ```tsx
  <Field name="city" label={t('warehouse.postalPicker.label')}><PostalLocalityPickerInput /></Field>
  <DerivedLocalityFields />
  ```
- Almacenes (`/warehouse/warehouses`, `WarehouseListScreen`; maqueta `almacenes()`, Lote 1): filtros arriba en el cliente
  (Código, Nombre, Tipo de zona —`zoneTypeCodes`—, Estatus como `SearchSelect`; Dirección como texto sobre dirección, ciudad,
  estado y ZIP: `filterWarehouseRows` en `warehouseFilters.ts`), sin `QBox`; maestro-detalle `.whs-cols` (`warehouse.css`:
  tabla + panel de 300–420 px; una columna bajo 720 px): tabla Código, Nombre, Dirección, Zonas, Estatus y el elegido
  (`?warehouse=<publicId>`, por defecto el primero por código; fila `.sel`) con dirección, estatus, lápiz (abre la ficha) y
  "Zonas de este almacén" (fila `.unrow` por zona activa: el cuerpo abre `ZoneModal`; papelera = baja, con `aria-disabled` y
  el motivo en el tooltip si la zona tiene posiciones). Alta con `PostalLocalityPickerInput` y la casilla "Activo" informativa.
- Ficha del almacén (`WarehouseDetailScreen`, Lote 1): Datos con `PostalLocalityPickerInput` + `DerivedLocalityFields` y (Lote 16)
  la sección "Recepción" (`<fieldset>` con leyenda): "Modo de recepción" (`Select` con `useReceivingModeOptions()`) y "Posición de
  recepción por defecto" (D12: `BinPickerInput` con `zoneTypeCodes={RECEIVING_ZONE_TYPES}`; vaciarla manda
  `clearDefaultReceivingBin`); el PATCH lleva solo lo que cambió (`warehouseReceivingPatch`). Cambiar el modo abre un
  `ConfirmDialog` "¿Cambiar el modo de recepción?" con los conteos del almacén (`useReceipts({ warehousePublicId, phase: 'OPEN' |
  'PENDING_PUTAWAY', take: 1 })` → `total`, pedidos solo con el diálogo abierto) y guarda al confirmar. La lista de almacenes
  tiene la columna "Recepción" (chip con la etiqueta del modo) y el alta el "Modo de recepción" (por defecto Con acomodo); Zonas con
  filtros Código/Nombre/Tipo en el cliente + "Incluir inactivas", clic en la fila = `ZoneModal`, baja/reactivación como íconos
  (`IconPower`/`IconRotateCcw`); Posiciones paginada en el servidor (`binsQuery` de `warehouseFilters.ts`: Código → `search`,
  Zona → `zoneIds`, Pasillo/Rack/Nivel/Posición con 300 ms de pausa, "Incluir inactivas", "Solo con existencia"; Exportar =
  `exportWarehouseBins(publicId, query)`), columnas Cupo y Ocupación, clic en la fila = `BinModal`, "Asignar cupo"
  (`BinCapacityModal` con la Zona y los textos de ubicación del filtro). Controles sueltos de
  filtro en `filterControls.tsx`: `TextFilter` (`label`, `value`, `onChange`, `placeholder?`, `maxLength?`, `type?:
  'search' | 'text'`) y `ToggleFilter` (`label`, `checked`, `onChange`); ambos se anotan en la línea de filtros de las
  exportaciones (ver "Encabezado de las exportaciones y línea de filtros").
- `ProductEditorModal` (`ProductEditorModal.tsx`, maqueta `renderProductModalHtml`): el ÚNICO alta/edición de producto (no hay
  pestaña "Datos"). Props `open`, `product: ProductDetailDto | null` (`null` = "Nuevo producto"), `onClose`, `onCreated?(publicId)`.
  Campos en el orden de la maqueta (SKU —bloqueado al editar— · Unidad, Nombre, Marca · Modelo (Lote 12), Categoría · Rastreo, Dueño
  del inventario, Costo de compra · Precio de venta, Almacén · Posición por defecto, Total —solo lectura, "usa Ajustar abajo"— · Punto
  de reorden). Unidad, Categoría (etiqueta = ruta "Raíz / Hija") y Rastreo son `ComboSelectInput`; Marca es texto libre con
  sugerencias (`<datalist>` de `useProductBrands`) y Modelo texto libre (máx. 100 cada uno; en PATCH solo se mandan si cambiaron: `''`
  = quitar). El Total sale de `useProduct` (se refresca solo tras un ajuste). Al editar, interruptor "Producto activo"
  (deactivate/reactivate al guardar; bloqueado con saldo en mano, con la nota de la maqueta), bloque "Ajustar inventario"
  (`inventory.adjust`; Lote 12: oculto tras "Añadir ajuste"; Lote 14: las mismas piezas del modal de ajuste —`useAdjustmentForm`
  con `fixedProduct` + `AdjustmentFields`: Subir/Bajar, cantidad positiva y motivos según la dirección—; al abrirlo Cantidad, Motivo con buscador sin los reservados al sistema,
  Almacén · Posición —por defecto los del producto— y Nota obligatoria que va en `notes`; "Aplicar ajuste" con el producto fijo
  refresca el Total y vuelve a ocultar el bloque limpio; un 409 `insufficient_stock` queda en el aviso del propio bloque, que sigue
  abierto; "Cancelar ajuste" lo cierra) y "Ver lotes"/"Ver series" (según el rastreo) → `/warehouse/products/{publicId}?tab=lots|serials`.
  Código de barras, peso, volumen, mínimo/máximo de picking y campos personalizados van plegados en "Más datos del producto" (se
  abre solo si alguno trae error). Sin `inventory.manage` es de solo lectura ("Ver datos del producto", botón "Cerrar").
  **Lote 230 (manda sobre el orden de arriba):** ventana `xl` con bloques con título (`EditorBlock`: `section` + `h3.pe-block-title` + rejilla
  `.pe-grid` de 4 columnas, 3 bajo 1100 px, 2 bajo 720 px y UNA bajo 480 px; `.span2`/`.span3`/`.pe-span-all`): **Identificación** (SKU · Nombre ·
  Unidad · Categoría como ruta «Raíz → Hija» · Marca · Modelo), **Inventario** (Rastreo · Dueño · Rotación · Empaque · Unidades por empaque ·
  Código de barras · Punto de reorden · Almacén y Posición por defecto · Mínimo y Máximo de picking · Total · "Producto activo"), **Precios** y
  **Medidas y peso**; los campos personalizados al final (bloque oculto por CSS si no hay ninguno). Ya no hay "Más datos del producto". La ayuda
  larga (empaque, rotación) va en el «?» (`Field tip`). Medidas y peso: unidad de las medidas (IN/CM/FT/M, obligatoria; la del producto o la
  sugerida por `useUnitsSuggestion()` = `GET /products/units-suggestion`), largo, ancho, alto; con las tres el volumen sale calculado y NO
  editable (en in³/cm³/ft³/m³, con su equivalente en m³), si falta alguna se escribe a mano en esa unidad cúbica (viaja como `volumeM3`); peso con
  su unidad (LB/KG). Al guardar viajan `length/width/height/dimensionUnit/volumeM3/weight/weightUnit` (en el PATCH solo lo que se tocó; una medida
  vaciada = 0) y ya no `weightKg`. Reglas puras en `productMeasures.ts` (abajo, "Lote 230"). El bloque «Foto» (lote 229) va junto a Identificación.
  `ProductEditorByIdModal` (`publicId: string | null`, `onClose`) pide la ficha y abre el mismo modal (clic en una fila de Productos).
  La ruta `/warehouse/products/:publicId` es la vista de solo lectura de Lotes/Series: sin `?tab=` abre el modal al entrar.
  ```tsx
  <Can perm="inventory.manage"><button className="btn flow" onClick={() => setCreating(true)}>{t('warehouse.products.new')}</button></Can>
  <ProductEditorModal open={creating} product={null} onClose={() => setCreating(false)} />
  <ProductEditorByIdModal publicId={editingPublicId} onClose={() => setEditingPublicId(null)} />
  ```
- `ResolveShortageModal` (`ResolveShortageModal.tsx`): resolver el faltante de una línea de compra (CLOSE, REORDER,
  MANUAL_ADJUSTMENT) con `useResolveShortage`; lo usa la pestaña Faltantes de la ficha de la orden (Lote 14: el único lugar
  donde se resuelven los faltantes). Props `open`, `onClose`, `po` (mínimo `{ publicId, warehousePublicId, rowVersion? }`: lo cumplen
  `PurchaseOrderDto` y `PoShortageSummaryDto`), `line: ShortageLineDto | null`, `initialAction?` (por defecto CLOSE),
  `initial?: { quantity?, notes? }` (precarga desde la fila), `onResolved?(result)` (con él, quien lo abre pone su aviso; sin
  él, 'Faltante resuelto.'). Pinta arriba "SKU · Producto — Faltante: N". REORDER solo con `purchasing.manage`;
  MANUAL_ADJUSTMENT solo con WMS_LOTSERIAL (posición con `BinPickerInput` del almacén de la orden, lote o series según el
  producto, que se consulta solo en esa acción). Cerrar/Reordenar mandan `quantity` = el pendiente que se ve: si cambió en el
  servidor, el 400 ('Cerrar y Reordenar resuelven el faltante completo (N)…') sale en el aviso de arriba del `Form`. Notas:
  obligatorias solo en MANUAL_ADJUSTMENT (`adjustNotesSchema`, asterisco solo con esa acción), opcionales en Cerrar/Reordenar
  (máx. 300 en todas); el 400 del API en `errors.notes` queda bajo el campo.
  ```tsx
  <ResolveShortageModal open onClose={() => setResolving(null)} po={summary} line={line} initialAction="MANUAL_ADJUSTMENT"
    initial={{ quantity: 1, notes: 'Apareció en muelle' }} onResolved={(r) => toast.success(…)} />
  ```
- Ajuste y transferencia de inventario (Lote 14, D11 y hallazgo 3). Los usan 'Transferencias y ajustes', el Kárdex y (el
  ajuste) la ficha del producto:
  | Pieza | Props / firma | Uso |
  |---|---|---|
  | `InventoryAdjustModal` | `open`, `onClose`, `initial?: AdjustInitial` (`{ productPublicId?, warehousePublicId?, binId?, direction?: 'up' \| 'down' }`) | "Ajuste de inventario": **Subir / Bajar** (`AdjustDirectionInput`, radios `.seg.adj-dir`; obligatorio: 'Elija si el ajuste sube o baja el inventario.') + cantidad POSITIVA ('La cantidad debe ser mayor que cero.'); la pantalla pone el signo (el API sigue recibiendo `quantity` con signo). Motivo con buscador (`ComboSelectInput`) según la dirección (`reasonsForDirection`: Encontrado solo al subir; Daño, Pérdida y Vencido solo al bajar; nunca los del sistema); al cambiar de dirección se quita un motivo que ya no vale. Pista "Disponible en la posición: N" y, al bajar, 'No puede bajar más de lo disponible en la posición ({qty}).'. LOT: al subir, número de lote; al bajar, lote con saldo en la posición (`lotId`). SERIAL: al subir, series nuevas; al bajar, series disponibles en la posición (`SerialsPickInput`); la cantidad es el número de series. Nota obligatoria (`adjustNotesSchema`). Se monta limpio al abrir. |
  | `useAdjustmentForm({ initial?, fixedProduct? })` + `<AdjustmentFields state />` (`adjustmentForm.ts`, `InventoryAdjustModal.tsx`) | `state = { form, tracking, direction, available, balances, serials, picked… }`; `useSubmitAdjustment()` → `(values, tracking) => cantidad con signo` | los campos del ajuste dentro de cualquier `<Form form={state.form}>`; con `fixedProduct` no se elige producto (bloque "Ajustar inventario" de `ProductEditorModal`). Posición: al **Subir**, cualquiera del almacén; al **Bajar**, solo donde el producto tiene disponible (`state.downBins`/`downBinsLoading`: saldos del almacén con `onlyAvailable`, `downBinOptions` por código, "A-01 · A · 5 disp."), deshabilitada sin producto ("Elija primero un producto"); una posición que deja de aplicar al cambiar producto, almacén o dirección se quita sola; si los saldos no se pueden leer se ofrecen todas (el servidor valida). El esquema (`adjustFormSchema(t, lang, { tracking, direction, available })`) se arma con lo que avisan los controles (`onPicked`). |
  | `InventoryTransferModal` | `open`, `onClose` | "Transferencia de inventario" en el orden **origen → ítem → destino**: almacén y posición de origen (`onlyWithStock`) → ítem (`ComboSelect` sobre los saldos disponibles de esa posición: producto + lote, "disponible N") → series si es SERIAL (las disponibles en la posición; cantidad = número de series) → almacén de destino (arranca en el de origen) y posición → cantidad (tope: lo disponible del ítem, 'No puede transferir más de lo disponible en la posición ({qty}).') → notas. Manda `lotId` y `serialNumbers`. |
  Lógica pura: `adjustmentReasons.ts` (`reasonsForDirection`, `reasonAllowed`, `signedAdjustQuantity`, `UP_ONLY_REASONS`,
  `DOWN_ONLY_REASONS`), `movementForms.ts` (`adjustmentBody`, `availableAt`, `binStockOptions(balances)` —una fila por posición con disponible > 0, sumando lotes, en el orden recibido—, `downBinOptions`, `lotOptions`, `transferItemOptions`,
  `transferItemKey`/`parseTransferItemKey`, `serialsAt`) y `productRules.ts` (`adjustDirectionSchema`, `adjustMagnitudeSchema`).
  ```tsx
  <Can perm="inventory.adjust"><button className="btn" onClick={() => setAdjusting(true)}>{t('…adjust')}</button></Can>
  <InventoryAdjustModal open={adjusting} onClose={() => setAdjusting(false)} initial={{ warehousePublicId, binId }} />
  <InventoryTransferModal open={transferring} onClose={() => setTransferring(false)} />
  ```
- `KardexTransactionModal` (Lote 14; `txnId: number | null`, `onClose`): detalle de SOLO LECTURA de un movimiento
  (`GET /inventory/transactions/{id}`): fecha y hora, usuario ("Sistema" sin usuario), tipo en chip de color, producto, dueño,
  categoría, cantidad con signo y color (una transferencia interna, sin signo), de → a, lote (vence), serie, motivo, origen y
  nota; "Documento de origen" (número, estatus, fecha, parte, referencia; la tarea de almacén con su documento padre) con
  "Abrir" solo si el usuario tiene el permiso y el módulo de esa pantalla (`documentLink`: recibo `?receipt=`, recolección,
  conteo `?count=`, compra, orden, producto, plan de cruce); "Movimientos relacionados" (mismo documento o mismo asiento, tope
  200, `exportable={false}`, el propio resaltado). El 404 'Movimiento no encontrado.' se muestra tal cual.
  `<KardexTransactionModal txnId={txnId} onClose={() => setTxnId(null)} />`
- `kardexView.ts` (Lote 14, puro): `InventoryFilterState` (filtros compartidos del Kárdex) con `EMPTY_INVENTORY_FILTERS`,
  `kardexQuery`/`summaryQuery`/`balancesQuery`/`discrepancyQuery`, `TAB_FILTERS`/`filterApplies`/`inactiveFilters`,
  `filtersFromUrl`, `tabFromParam`, `txnParam`, `ownerQuery`, `rangeInverted`; y cómo se pinta un movimiento: `txnTypeTone`
  (RECEIPT `deliv`, ISSUE `route`, TRANSFER `disp`, ADJUSTMENT `fail`, CROSSDOCK `cod`), `movementQtyView`, `formatSignedQty`,
  `qtyClass`, `splitDateTime` (fecha y hora por separado), `lotSerialText`, `fromToText`, `movementOrigin` (manual, conteo,
  acomodo o reabasto…), `documentLink`, `binFilterLabel`, `summaryItems` (cifras de `SummaryBar`). `kardexColumns.tsx`:
  `useKardexColumns(ids)` con las columnas de un Kárdex (`date`, `time`, `type`, `sku`, `product`, `owner`, `category`,
  `qty`, `amount`, `position`, `from`, `to`, `lotSerial`, `reason`, `notes`, `origin`, `ref`, `user`; `KARDEX_COLUMNS` = las
  del Kárdex). `const columns = useKardexColumns(['date', 'time', 'type', 'sku', 'qty', 'position'])`
- Transferencias y ajustes (`/warehouse/transfers-adjustments`, `TransfersAdjustmentsScreen`; Lote 14; inventory.view +
  WMS_LOTSERIAL; en el menú después de Recolección y empaque): pestañas Ajustes (sin parámetro) y Transferencias
  (`?tab=transfers`), cada una con sus propios filtros (se conservan al cambiar de pestaña; lógica en `movementFilters.ts`:
  `adjustmentsQuery`, `transfersQuery`, `describeMovementFilters`) y la lista paginada en el servidor del Kárdex con TODOS los
  movimientos de su tipo, también los del sistema (D12), con "Solo manuales" (`manualOnly`). Ajustes: Fecha, Almacén, Producto,
  Dueño, Tipo de ajuste (Subir/Bajar → `direction` IN/OUT), Motivo; columnas Fecha, Hora, SKU, Producto, Dueño,
  Almacén/Posición, Lote/Serie, Cantidad ±, Motivo, Nota, Origen del movimiento y Usuario. Transferencias: Fecha, Almacén de
  origen/destino (`fromWarehousePublicIds`/`toWarehousePublicIds`), Producto, Dueño; columnas con Origen y Destino. Resumen
  (`SummaryBar`) con los mismos filtros; "Reporte de ajustes" con los filtros de la pestaña Ajustes; "Ajustar" y "Transferir"
  (`inventory.adjust`); clic en una fila = `KardexTransactionModal`. Sin `QBox`.
- Recibo (`/warehouse/receipts`, `ReceiptListScreen`; maqueta `recibo()`, Lote 13): maestro-detalle `.rcp-cols`. Estatus
  (colores del catálogo con `StatusChip`): Esperado → Recibiendo ⇄ Discrepancia → Completado / Completado con diferencia →
  Acomodado; los cambia el servidor (`isOpen` = los tres primeros). Pestañas `?tab=asns|putaway`; el recibo elegido va en
  `?receipt=<publicId>` (sin él, el primero; al cambiar de pestaña se quita; `/warehouse/receipts/:publicId` redirige aquí).
  | Pieza | Props / firma | Uso |
  |---|---|---|
  | `ReceiptFilterBar` (`ReceiptFilterBar.tsx`) | `value: ReceiptFilterState`, `onChange`, `statusCodes?` | Almacén (uno: `WarehousePicker`), Estatus y Tipo (`SearchSelect`), Creado, Producto (`ProductMultiFilter` con inactivos) y Diferencia (Faltante/Sobrante/Sin diferencia → `variance[]`); todo al API. No se llama `ReceiptFilters.tsx`: en Windows se confundiría con `receiptFilters.ts` |
  | `ReceiptMasterList` | `title`, `items`, `total`, `selectedId`, `onSelect(publicId)`, `onOpen(publicId)` (doble clic), `q`/`onQ` (`QBox` → `search`), `page`/`pageSize`/`onPage`/`onPageSize`, `exportRows` | filas `.unrow` (número + `StatusChip`; remitente o tipo; transporte · llegada esperada o alta · origen · documento · referencia), `ListPager` con Exportar (con `exportChildren`: cada recibo con sus líneas —`receiptExport.ts`, `exportReceiptsWithLines(query)`—; Excel/CSV una fila por línea, PDF un bloque por recibo con banda y líneas; sin columna "Líneas"; la usan Recibos y 'Acomodo pendiente') |
  | `ReceiptDetailPanel` | `publicId`, `onEditHeader()` | "Detalle del recibo · REC-…", "Origen · …", lápiz (modal del encabezado) e Historial; rejilla de líneas, notas y "Confirmar recibo" (deshabilitado con el motivo debajo); confirmado, `ReceiptPutawayTasks`. Lote 16 (modo del encabezado `receivingModeCode` = DIRECT): chip "Directo a posición" junto al estatus, "Usar posiciones sugeridas" (`warehouse.receive`, abierto y con líneas sin destino; toast "Se asignó posición a {n} línea(s); {m} sin sugerencia.", errores del API tal cual) y el motivo 'noTarget' "Falta la posición destino en {n} línea(s)." |
  | `ReceiptLinesEditor` + `useReceiptLineRows(receipt, { manual, editable, direct? })` | `receipt`, `state` (Lote 16: `state.pickTarget(key, bin \| null)` pone el destino y lo guarda al elegir; `state.mode.direct`) | Lote 16, `direct`: columna "Posición destino" (`BinPicker` controlado con `excludeZoneTypeCodes`, las sugeridas de `useReceiptTargetSuggestions` primero —solo se piden para líneas guardadas que reciben algo—, pista "Sugerida: {bin} · {motivo}" si la elegida no es esa y el aviso naranja `.rcp-over` "Excede el cupo de {bin}: caben {free}" con `targetFreeQty`; errores `targetBinId`/`targetBinCode` bajo el selector). Además: con documento lo esperado es de solo lectura y no hay fila para añadir; sin documento producto/esperado/recibido, papelera y siempre una fila vacía al final; guarda por fila (salir del campo, Enter o elegir producto) en fila única; `pagination={false}` y `exportable={false}` (rejilla de captura: excepción a la regla de Exportar); tarjetas si el panel mide < 600 px. Sus columnas no dependen de las filas (las celdas leen un contexto): una columna nueva por tecla volvería a montar el campo y perdería el foco |
  | `ReceiptHeaderModal` | `publicId` (null = alta), `preset?` (aviso), `onClose`, `onCreated?(dto)`, `onDeleted?(publicId)` | alta, edición (`PATCH`, solo lo que cambió, `rowVersion` de la caché) y "Borrar recibo" (`canDelete`); confirmado o sin `warehouse.receive`: solo lectura. Lote 16: "Modo de recepción" (alta: sigue al del almacén elegido mientras no se toque; '' = "El del almacén"; edición: el del recibo, `receivingMode` en el PATCH solo si cambió); en directo se oculta "Posición de recepción" |
  | `ReceiptLineCaptureModal` | `receipt`, `line`, `onClose`, `onSaved?` | lote (fabricación/vencimiento), series (SERIAL: lo recibido = número de series) y posición de la línea (Lote 16: oculta en un recibo directo) |
  | `ReceiptPutawayTasks` | `tasks`, `title?`, `queueLink?` | tareas PUTAWAY con `useTaskRowActions` |
  | `AsnsTab` / `AsnCreateModal` | `onReceive(asn)` / `onClose` | filtros Almacén, Cliente dueño, Referencia (300 ms) y Llegada esperada al API, sin `QBox`; alta con las líneas en una rejilla |
  | `PutawayPendingTab` | `selectedParam`, `onSelect`, `onOpenHeader` | recibos con `phase=PENDING_PUTAWAY` (Estatus limitado a Completado y Completado con diferencia) y sus tareas a la derecha; Lote 16: con un almacén DIRECTO en el filtro, aviso "{code} recibe directo a posición: aquí solo aparecen recibos anteriores al cambio o con cruce de muelle." |
  Lógica pura: `receiptFilters.ts` (`receiptListQuery`, `withPinned` —el recibo recién creado primero aunque los filtros lo
  excluyan, hasta cambiar un filtro—, `selectedReceiptId`, `hasDocument`, `receiptOriginText`) y `receiptLineEdit.ts` (filas
  como texto; `onReceivedInput` copia al esperado mientras se teclea si estaba vacío o en 0 y el recibo no tiene documento;
  `linePayload`, `reconcileRows`, `mergeSaved`, `confirmBlockers`, `rowErrorsFromProblem`; Lote 16: `onTargetPicked`,
  `rowNeedsTarget`, `missingTargets`, `confirmBlockers(rows, isOpen, manual, direct)` → 'noTarget').
  Lote 16, `receivingMode.ts` (puro, espejo de `ReceivingModeRules.cs`): `RECEIVING_MODE_DOMAIN`, `RECEIVING_MODES`,
  `TARGET_EXCLUDED_ZONE_TYPES`, `RECEIVING_ZONE_TYPES`, `normalizeReceivingMode`, `isDirectMode`, `effectiveReceivingMode`,
  `receivingModeLabel`, `inSentence`, `receivingModeChanged`, `warehouseReceivingPatch`, `exceedsCapacity`, `needsTarget`
  (recibido > 0, salvo LOT sin lote o con cruce de muelle), `topSuggestion`. `useReceivingModeOptions()`
  (`useReceivingModeOptions.ts`): las dos opciones SIEMPRE, con la etiqueta del catálogo o la de `warehouse.receivingModes.*`.
  En la lista maestra, los recibos directos llevan la etiqueta "Directo".
  ```tsx
  const lines = useReceiptLineRows(receipt, { manual: !hasDocument(receipt.header?.origin), editable: isOpen && canReceive })
  <ReceiptLinesEditor receipt={receipt} state={lines} />
  <button className="btn flow block" disabled={confirmBlockers(lines.rows, isOpen, manual) !== null}>…</button>
  // Lote 16: recibo directo a posición
  const direct = isDirectMode(receipt.header?.receivingModeCode)
  const lines = useReceiptLineRows(receipt, { manual, editable, direct })
  t(`warehouse.receipts.detail.blockers.${confirmBlockers(lines.rows, isOpen, manual, direct)}`, { n: missingTargets(lines.rows) })
  ```
- Conteo cíclico (`/warehouse/cycle-counts`, `CycleCountListScreen`; maqueta `conteo()`, Lote 14 P8, D2-D4 y D7-D10): filtros
  arriba y DOS paneles en `SplitPane storageKey="cycle-counts"` (34/66; bajo 900 px apilados). El conteo elegido va en
  `?count=<id>` (sin él, el primero de la lista). Filtros iniciales de la URL, leídos una vez al montar (Lote 15,
  `countFiltersFromUrl`): `warehousePublicIds`, `status`, `origins` (repetibles o con comas) y `from`/`to` (alta, 'YYYY-MM-DD');
  la franja "Almacén hoy" del Pulso manda `?status=RECONCILED_VARIANCE&warehousePublicIds=`. Estatus (colores del catálogo `CycleCountStatus`): Pendiente → Contado
  (solo a ciegas, desde la app) → Concordancia / Diferencia. "Conteo de lo cambiado" y "Nuevo conteo" con `warehouse.count`.
  | Pieza | Props / firma | Uso |
  |---|---|---|
  | `CycleCountFilterBar` | `value: CountFilterState`, `onChange`, `q`, `onQ` | Almacén, Zona (de los almacenes elegidos), Posición (`BinMultiFilter`), Producto, Estatus, Origen, Creado (días locales) y Buscar; todo al API |
  | `CountTaskList` | `items`, `total`, `selectedId`, `onSelect(id)`, `onDeleted?(id)`, `page`/`pageSize`/`onPage`/`onPageSize`, `exportRows` | filas `.unrow` (posición o "N posiciones" + `StatusChip`; "CC-… · Zona · N líneas · fecha"; origen y asignado) con íconos Asignar (`warehouse.manage`, abiertos, `taskId`) y Eliminar (Pendiente, `warehouse.count`, `ConfirmDialog`); sin `QBox`; `ListPager` con Exportar |
  | `CountDetailPanel` | `id: number \| null` | el conteo elegido: cabecera (estatus, origen, ventana de lo cambiado, asignado), Historial, "Refrescar foto", "Agregar lo encontrado", `CountScanBox`, rejilla con TODAS las líneas (Esperado, Contado editable en la fila, Varianza, Ajustado al cerrar) y "Confirmar conteo y ajustar" (un paso, `POST /reconcile`; deshabilitado con 'Faltan {n} línea(s) por contar.'). A ciegas: solo lectura |
  | `CountScanBox` | `lines`, `onPick(match)`, `disabled?` | combobox sobre las líneas; Enter con SKU, código de barras, lote o serie exactos (`matchCountLine`) elige la línea; varias → se elige; ninguna → 'Ese código no está en este conteo…' |
  | `CountQtyModal` / `AddFoundLineModal` (`CountLineModals.tsx`) | `line`, `scannedSerial?`, `isBlind?`, `onSave(body)`, `onClose` / `detail`, `onClose` | cantidad (foco puesto, Enter guarda) o series de una línea; línea nueva (lo encontrado) |
  | `CreateCountModal` / `ChangedCountModal` | `onClose`, `onCreated?` / `onClose`, `initialWarehousePublicId?`, `onCreated?(counts)` | alta manual con dos pestañas (Lote F13): **Por posiciones** (almacén, zonas, posiciones) y **Por producto** (almacén + `ProductPickerInput`; manda `productPublicIds:[producto]` sin posiciones ni `allowEmpty`; el 400 `filters` del servidor se repinta bajo el selector con `remapProblemFields`; el valor `mode` vive en el formulario) / "lo cambiado": almacén (de solo lectura si hay uno), Desde/Hasta en hora de la compañía (por defecto la ventana del servidor; tocadas se mandan en UTC), zonas, "Incluir posiciones vacías", vista previa en vivo y su `problem` tal cual (sin crear) |
  | `useCountDrafts(detail)` | → `{ drafts, errors, saving, input, save, capture, flush, rowVersion }` | captura en la fila: texto por línea, guardado al salir o con Enter en FILA ÚNICA con el rowVersion más reciente; `flush()` antes de confirmar |
  Lógica pura en `countView.ts`: `CountFilterState`/`EMPTY_COUNT_FILTERS`, `countFilterQuery`, `countListQuery`, `countParam`, `countFiltersFromUrl`,
  `selectedCountId`, `countWhere`, `isCountClosed`/`isCountEditable`, `matchCountLine`, `scanOptions`, `lineVariance`,
  `pendingLines`, `confirmBlocker`. La hora de la compañía (`tenantTimeZone()`, `zonedInputFromUtc`, `utcFromZonedInput`) vive
  desde el Lote 15 en `src/kernel/api/tenantZone.ts` (ver "Hora de la compañía"). Estilos `.cc-*` en `warehouse.css`.
  ```tsx
  <SplitPane storageKey="cycle-counts" defaultRatio={0.34} minPx={[300, 480]}>
    <CountTaskList items={items} total={total} selectedId={id} onSelect={select} … /><CountDetailPanel id={id} />
  </SplitPane>
  ```
  **Lote F12 — conteo por producto: revisión rápida y corrección del supervisor** (contrato del servidor en `docs/lote21-decisiones.md`).
  Pestañas `Conteos` (sin parámetro) y `Por revisar` (`?tab=review`, solo con `warehouse.count`: sin él no se pinta y `?tab=review`
  abre la lista de siempre; `countTabFromParam(raw, canReview)`). Al cambiar de pestaña se quita `?count=`.
  | Pieza | Props / firma | Uso |
  |---|---|---|
  | `CountReviewTab` (`CountReviewTab.tsx`) | `countId` (`?count=`; null = el primero de la página), `onSelect(id)` | la pestaña completa: `SplitPane storageKey="cycle-count-review"` (50/50) con la lista "Por revisar" (`GET /cycle-counts/review`, paginada en el servidor, orden local de la página; columnas Elegir, Conteo, Contó, Producto "y N más", Posiciones, Líneas, Con diferencia, Correcciones, Estado; tarjetas con el panel < 720 px; filtros Almacén (uno), Contó y `QBox` → `search`) y `CountDetailPanel` a la derecha. "Cerrar los que cuadran": los elegidos que cuadran o, sin elegir, todos los que cuadran de la página → `POST /cycle-counts/reconcile-matching { ids, comment }` con confirmación (cuántos y cuáles, comentario ≤ 500) y un modal de resultado (cerrados; omitidos con su motivo en español y botón para abrirlos) |
  | `ReconcilePreviewModal` (`ReconcilePreviewModal.tsx`) | `count: { id, number? }`, `onClose`, `onConfirmed?(dto)` | "Confirmar conteo y ajustar" pasa por aquí: `GET /cycle-counts/{id}/reconcile-preview` → `SummaryBar` (Líneas, Por contar, Con diferencia, Movimientos, Con error), avisos (faltan líneas, Concordancia, saldo movido, `blockingError`) y tabla por posición (Posición con chip provisional, Producto, Lote, Existencia actual, Reservado, Contada con chip "Corrección", Ajuste ± con `qty-in/qty-out`, Saldo resultante, Error). Con algo que bloquea (`previewBlocker`), Confirmar se deshabilita con el motivo. Confirmar = `reconcile` con el `rowVersion` DE LA VISTA PREVIA (409 → recalcula ficha y vista previa) |
  | `CountDetailPanel` (cambios) | igual | con captura en la web pide la vista previa y agrega SIEMPRE las columnas Ajuste (contra la existencia actual, con el error de la línea) y Evidencia (*Contó X (quién, cuándo) · Corrección · Corregido a Y (quién, cuándo)*; en solo lectura solo si alguna línea la tiene). Un conteo Contado abre con **solo las líneas que fallan** (interruptor "Ver todas"); la línea tocada en la sesión se queda a la vista. Posición provisional: chip "Posición pendiente de revisión" y, con `warehouse.manage`, "Confirmar posición". Las columnas no dependen de datos que llegan después de montar: `FlexRender` volvería a montar las celdas y el campo perdería el foco |
  Hooks (`api.ts`): `useCycleCountReview(query)`, `exportCycleCountReview(query)`, `useReconcilePreview(id, { enabled })` (sin
  `keepPreviousData`; 403 sin sacar de la pantalla), `useReconcileMatching()` → `mutateAsync({ ids?, warehousePublicId?, comment?,
  includeOpen? })`, `useConfirmProvisionalBin()` → `mutateAsync({ publicId, binId })`. Toda escritura del conteo invalida también
  "Por revisar" y la vista previa (`warehouseKeys.cycleCountReview`, `warehouseKeys.reconcilePreview`).
  Lógica pura en `countReview.ts`: `reviewState(item)` (`errors` > `pending` > `difference` > `matches`; nunca "Cuadra" si el servidor
  no dijo `matches`), `REVIEW_STATE_TONE`/`REVIEW_STATE_ORDER`, `reviewProduct`, `ReviewFilters`/`reviewFilterQuery`/`reviewListQuery`,
  `counterOptions(seen, users)` + `rememberCounters` (opciones de "Contó": los vistos en las páginas y, con `admin.users`, los usuarios),
  `idsToClose(items, selected)`, `keepSelection`, `skipReasonText(skip, t)` / `bulkSummary(result, t)` (motivos `WouldPost`, `Errors`,
  `Pending`, `Stale`, `NotCounted`, `AlreadyReconciled`, `NotFound`, `NoLines`, `Failed`; desconocido → el `reason` del servidor),
  `previewLineFails`, `previewByLine`, `failingLines(lines, preview, variance, pinned)`, `lineEvidence(line)` + `evidenceText(ev, t, num,
  when)`, `previewBlocker(preview)`, `adjustmentClass(n)`, `signedQty(n, num)`, `BULK_COMMENT_MAX`.
  ```tsx
  {tab === 'review' ? <CountReviewTab countId={countId} onSelect={select} /> : <CountsTab … />}
  {confirming && <ReconcilePreviewModal count={{ id, number: count.number }} onClose={() => setConfirming(false)} />}
  const rows = showAll ? lines : failingLines(lines, previewByLine(preview.data), (l) => lineVariance(l), pinned)
  ```
  Posiciones provisionales en el listado del almacén: `binsQuery(text, zoneIds, includeInactive, onlyWithStock, onlyProvisional?)`
  (→ `isProvisional=true`); la pestaña Posiciones de la ficha tiene el chip, el filtro "Solo pendientes de revisión" y la acción de
  fila "Confirmar posición" (`warehouse.manage`); Ubicaciones, solo el chip.
- Tareas de almacén (sin pantalla ni ítem de menú: la maqueta no los tiene). Cada tipo vive en la pantalla de su flujo:
  PUTAWAY → Recibo: pestaña 'Acomodo pendiente' (`?tab=putaway`, Lote 13: lista de recibos con acomodo por cerrar y las
  tareas del elegido a la derecha) y 'Tareas de acomodo' debajo del detalle de un recibo confirmado (`ReceiptPutawayTasks`);
  REPLENISH → Recolección y empaque, pestaña 'Reabasto' (`?tab=replenish`, con 'Correr reabasto'); COUNT → Conteo cíclico
  (Lote 14, D10: sin pestaña propia; se asigna con el ícono de la lista —`AssignTaskModal` con `{ id: taskId,
  assignedToUserId }`— y se cierra al confirmar el conteo); CROSSDOCK → Cruce de muelle, pestaña 'Tareas de
  cruce' (solo con WMS_LOTSERIAL, 403 sin sacar de la pantalla). PICK/PACK/LOAD no tienen handler en el API (D41).
  | Pieza | Props / firma | Uso |
  |---|---|---|
  | `TaskQueue` (`taskQueue.tsx`) | `types: WarehouseTaskType[]`, `title`, `icon?`, `actions?` (cabecera del panel), `handleAccessDenied?` (false = 403 sin redirigir) | filtros (almacén, estatus, asignadas a mí, incluir cerradas) + `Panel` con la cola paginada en el servidor (`GET /warehouse-tasks?types=`); columna Tipo solo con más de un tipo; acciones de `useTaskRowActions` |
  | `ReplenishButton` (`taskQueue.tsx`) | `className?` (por defecto `btn flow`) | 'Correr reabasto' con su diálogo (almacén opcional); solo con `warehouse.pick` |
  | `useTaskRowActions()` (`taskActions.tsx`) | → `{ rowActions: RowAction<WarehouseTaskDto>[], dialogs }` | Asignar (`warehouse.manage`), Iniciar y Completar (permiso del handler: PUTAWAY `warehouse.receive`, REPLENISH `warehouse.pick`, COUNT `warehouse.count`, CROSSDOCK `warehouse.crossdock`; Completar solo con `completableFromQueue`, con `BinPicker` y las `suggestedBinIds` del acomodo primero) y Cancelar (PUTAWAY/REPLENISH, `warehouse.manage`); pinta `dialogs` una vez |
  | `AssignTaskModal`, `CompleteTaskModal` (`taskDialogs.tsx`) | `task`, `open`, `onClose` | los diálogos que abre `useTaskRowActions` |
  ```tsx
  <TaskQueue types={['REPLENISH']} title={t('warehouse.pickBatches.replenishTitle')} icon={<IconBasket />} />
  const { rowActions, dialogs } = useTaskRowActions()
  <DataTable columns={cols} rows={receipt.putawayTasks ?? []} rowKey={(r) => r.id ?? 0} rowActions={rowActions} />{dialogs}
  ```
  `useWarehouseTaskAction` invalida la cola, la ficha del recibo y, al completar, recibos, planes de cruce y el inventario.
- Productos e inventario (`/warehouse/products`, `ProductListScreen`; maqueta `inventario()`, Fase 8, Lote 12): un solo ítem de
  menú. Cabecera con "Reporte de inventario", "Reporte de ajustes" y (Lote F14) "Códigos de barras" con su selector de columnas (PDF, ver abajo) y "Nuevo producto" (`inventory.manage`). Río de
  KPIs de todo el catálogo (`useProductInventoryKpis`, todos `take=1`: SKUs activos = `products?activeOnly=true` → `total`;
  Unidades totales = `inventory/balances?includeZero=false` → `totalOnHand`; Bajo mínimo = `products?belowMin=true`; Con número de
  serie = `products?activeOnly=true&serialOnly=true`, y `products?serialMissing=true` para el aviso). Cada KPI es un botón
  (`.inv-kpi`, `aria-pressed`, activo `.on`) que filtra la tabla con `?kpi=active|available|low|serial` (activos; Unidades
  totales = activos con existencia EN MANO > 0 = `activeOnly`+`onlyOnHand` —decisión del 2026-09-30; su vista es "Activos con
  existencia" y su aviso (`title`) dice que la cifra suma también la existencia de los inactivos, porque sale de
  `/inventory/balances`—; `belowMin`; `serialOnly`); otro clic o "Limpiar" lo quita. Lote 15: `?warehousePublicIds=` (repetible)
  elige los almacenes al abrir (una vez; lo manda la franja "Almacén hoy" con `?kpi=low`). El KPI viaja al Reporte de inventario con
  `productListQuery` (mismo filtro que la tabla). Bajo mínimo va en
  naranja (`.money`: número y borde al pasar el mouse) solo si es > 0; Con número de serie, solo si hay productos SERIAL con series
  incompletas, con "N sin series completas". Filtros encima del panel, todos al API y a la página 1: Almacén (`SearchSelect` →
  `warehousePublicIds`: acotan las cantidades de cada fila a esos almacenes, no quitan productos), SKU (`ProductMultiFilter` con
  inactivos → `productPublicIds`), Nombre (`TextFilter`, 300 ms → `name`), Categoría (`categoryIds`, con subcategorías) y Marca
  (`SearchSelect` sobre `useProductBrands` → `brands`); sin `QBox`. Tabla paginada en el servidor: SKU, Producto, Categoría, Marca
  (modelo tenue debajo; exporta "Marca · Modelo"), Dueño ("Propio" tenue), Disponible, Reservado ('—' en cero), Total, Rastreo
  (etiqueta de `TrackingType`), Estado (Inactivo / Bajo mínimo / OK; fila inactiva atenuada). Exportar = todo lo filtrado. Clic =
  `ProductEditorByIdModal`. Pestaña Categorías en `?tab=categories`.
  - `productFilters.ts` (puro): `ProductFilterState` (`warehouses`, `products`, `name`, `categoryIds`, `brands`, `kpi`),
    `EMPTY_PRODUCT_FILTERS`, `productListQuery(f)` (tabla, Exportar y Reporte de inventario), `adjustmentsKardexQuery(f)`
    (`types=[ADJUSTMENT]` + almacenes, productos, categorías, marcas y nombre; el KPI no aplica a movimientos), `kpiQuery`,
    `parseKpiParam`, `toggleKpi`, `describeProductFilters(f, names, t, 'inventory' | 'adjustments')` ("Filtros aplicados" con
    nombres; un id sin nombre se muestra tal cual).
  - `inventoryReports.ts`: `generateInventoryReport(ctx)` (todos los productos con `productListQuery` de a 200 hasta 10 000,
    agrupados por categoría con subtotal de unidades y valor, total general; Valor = Total × costo de compra —sin costo, '—' y
    aviso—; nota de que no hay costo promedio ni por lote; aviso si se truncó) y `generateAdjustmentsReport(ctx)` (movimientos
    ADJUSTMENT del Kárdex con los filtros trasladados, del más reciente al más antiguo: Fecha y hora, SKU, Producto —con lote o
    serie debajo—, Almacén / Posición —destino si entra, origen si sale—, Cantidad ±, Motivo, Nota, Usuario; entradas, salidas y
    neto; aviso si hay KPI elegido o si se truncó). `ctx` = `{ t, lang, company, user, filters, names }`. Armadores puros:
    `buildInventoryReport`, `buildAdjustmentsReport`, `groupInventoryByCategory`, `inventoryValue`, `adjustmentLocation`,
    `adjustmentTotals`.
  - `InventoryReportButtons.tsx`: `<InventoryReportButton filters className? />` y `<AdjustmentsReportButton filters className? />`
    (resuelven nombres de almacenes/categorías, compañía y usuario; "Generando…" mientras tanto; error → toast). Para repetir el
    reporte de ajustes en otra pantalla:
    ```tsx
    <AdjustmentsReportButton filters={{ ...EMPTY_PRODUCT_FILTERS, warehouses: [warehousePublicId] }} />
    ```
    Lote 14 (hallazgo 22): `<AdjustmentsReportButton query={{ kardexQuery, filterLabels }} />` = con la consulta del Kárdex ya
    armada (fechas, dueño, dirección, motivo, "Solo manuales"…; se fuerza `types=[ADJUSTMENT]` y se quita la página:
    `adjustmentsReportKardexQuery`) y sus "Filtros aplicados" ya traducidos; manda sobre `filters` (sin aviso de KPI). Así lo
    usa 'Transferencias y ajustes' con `adjustmentsQuery(f)` y `describeMovementFilters(f, names, t)`.
  - Lote F14 — códigos de barras para el conteo (`barcodeReports.ts`, `BarcodeReportButtons.tsx`): `<ProductBarcodeReportButton
    filters className? />` (cabecera de Productos e inventario) y `<BinBarcodeReportButton warehousePublicId warehouse={{ code,
    name }} zones query extraFilters? className? />` (cabecera de la tabla de Posiciones y de la pestaña Posiciones de la ficha;
    `query` = la del listado sin `skip`/`take`, null = filtros imposibles → reporte vacío; `extraFilters` = filtros que la barra
    no tiene, p. ej. el almacén de la ficha). Ambos dentro de `<Can perm="inventory.view">` (`BARCODE_REPORT_PERMISSION`), con
    `ReportButton` (exportado de `InventoryReportButtons.tsx`: "Generando…", toast de error) y un `<select>` "Automático /
    2 columnas" (`.bc-report .bc-cols`, etiqueta `sr-only`). El código lleva el SKU exacto (no el `barcode` del producto) o el
    código exacto de la posición. Puros: `groupProductsForBarcodes(items, rutas, lang)` (por categoría con su ruta, "Sin
    categoría" al final, SKU en orden natural), `groupBinsForBarcodes(bins, lang)` (por `binFirstNumber(code)` = primera
    secuencia de dígitos, comparada como número —01 y 1 juntos, 2 antes que 10—, título con el texto del primer código; sin
    dígitos → "Otras posiciones" al final; código completo en orden natural), `naturalCompare(lang)`, `buildProductBarcodeReport`,
    `buildBinBarcodeReport`, `productBarcodeRow`, `binBarcodeRow`. `useProductReportContext(filters)` (`useProductReportContext.ts`)
    = contexto de los reportes de Productos (nombres de almacenes y categorías, compañía, usuario).
    ```tsx
    <ProductBarcodeReportButton filters={filters} />
    <BinBarcodeReportButton className="btn sm" warehousePublicId={id} warehouse={w} zones={zones} query={impossible ? null : query} />
    ```
- Kárdex de movimientos (`/warehouse/kardex`, `InventoryScreen`; maqueta `ledger()`): pestañas Kárdex (primera, sin
  parámetro), Saldos (`?tab=balances`) y Conciliación (`?tab=reconciliation`), con Ajustar/Transferir en la cabecera (modales
  del Lote 14). **Lote 14 (hallazgo 6): los tres tabs COMPARTEN los filtros** (`InventoryFilterState` en la pantalla,
  `InventoryFilterBar.tsx`): Fecha, Tipo, Almacén, Posición (`BinMultiFilter`), Producto (con dados de baja), Categoría, Dueño,
  Motivo, Dirección (entradas/salidas), Lote, Serie y "Solo manuales"; más "Incluir en cero"/"Solo con disponible" en Saldos y
  Estatus (por defecto Pendiente) en Conciliación. Cambiar de pestaña NO descarta nada; un filtro que la pestaña no aplica
  (`TAB_FILTERS`: Saldos no filtra por fechas, tipo, dueño, motivo, dirección ni "Solo manuales"; Conciliación, solo almacén,
  posición, producto, categoría, fechas y estatus) se atenúa y, si tiene valor, se nombra en la ayuda bajo la barra. Arriba de
  Kárdex y Saldos, `SummaryBar` con `GET /inventory/transactions/summary` y los MISMOS filtros (en Saldos además En mano y
  Disponible del `BalancePageDto`, D13). Columnas del Kárdex (`KARDEX_COLUMNS`): Fecha, Hora, Tipo, SKU, Producto, Dueño,
  Categoría, Cantidad, Almacén/Posición, Lote/Serie, Motivo, Origen y Usuario; clic en una fila = `KardexTransactionModal`.
  Conciliación = `DiscrepanciesPanel` (descuadres paginados, "Ejecutar conciliación" —los productos del filtro o todos— y
  "Revisión automática: al día / N en cola") + `DiscrepancyModal` (datos, reservado, últimos movimientos e historial;
  "Corregir el saldo según el Kárdex" solo en descuadres por posición y "Descartar" con nota obligatoria, `inventory.adjust`;
  tras corregir, "Crear conteo de esa posición" con `POST /cycle-counts` y `binIds`, `warehouse.count.capture`; los mensajes
  del API tal cual).
  **Contrato de la URL** (se lee UNA vez al montar; los filtros valen para las tres pestañas): `tab`, `warehousePublicIds`,
  `product` (publicId; el SKU se resuelve con su ficha, `useProductsByPublicId`; si no se puede leer, 'Producto no
  disponible'), `categoryIds`, `types`, `reasons`, `direction` (IN/OUT), `manualOnly=true`, `from`/`to` (YYYY-MM-DD),
  `refEntity`+`refId` (documento de origen: píldora "Documento: CYCLE_COUNT #3" que se puede quitar), `status` (descuadres),
  `txn=<id>` (abre el detalle de un movimiento; se pone y se quita al abrir/cerrar) y `discrepancy=<publicId>` (abre un
  descuadre; sin `tab` implica Conciliación: así llega el "Revisar" de "Necesita tu atención"). Al cambiar de pestaña la URL
  queda solo con la pestaña (los filtros se quedan en pantalla). Lo usan los enlaces de Pulso (`?tab=balances&categoryIds=…`,
  `?product=…`), los reportes de Productos e inventario (`?types=ADJUSTMENT`), el conteo cerrado (`?refEntity=CYCLE_COUNT&refId=`)
  y el Pulso (`?tab=reconciliation&discrepancy=`). `/warehouse/inventory` redirige aquí (`legacyInventorySearch`).
  ```tsx
  <Link to={`/warehouse/kardex?tab=reconciliation&discrepancy=${publicId}`}>{t('…review')}</Link>
  <Link to={`/warehouse/kardex?refEntity=CYCLE_COUNT&refId=${count.id}`}>{t('…seeAdjustments')}</Link>
  ```
- `productRules.ts`: esquemas zod de peso (`weightKgSchema`), volumen (`volumeM3Schema`) y costo/precio (`moneySchema(t, 'cost' |
  'price')`: mensaje de decimales por campo y tope `< 10¹⁴`) con los mensajes del manual 06, y la cantidad de un ajuste manual
  (`adjustQuantitySchema(t)`: obligatoria, ≠ 0, ≤ 3 decimales, con signo; desde el Lote 14 los ajustes usan Subir/Bajar con
  `adjustDirectionSchema(t)` —'Elija si el ajuste sube o baja el inventario.'— y `adjustMagnitudeSchema(t)` —positiva: 'La
  cantidad debe ser mayor que cero.'—); Lote 12: `brandModelSchema(t, 'brand' | 'model')` (opcional, recortado, ≤ 100, mensaje del API) y
  `adjustNotesSchema(t)` (nota obligatoria de TODO ajuste manual, ≤ 300, mensajes exactos del API —400 en `errors.notes`—: la
  usan el bloque de ajuste de `ProductEditorModal`, `InventoryAdjustModal` del Kárdex y la acción MANUAL_ADJUSTMENT de
  `ResolveShortageModal`); pruebas en `productRules.test.ts`.
- Ficha de la orden de compra (`PurchaseOrderDetailScreen`, decisión del 2026-09-30): Proveedor (`ComboSelectInput` sobre
  `useSuppliers({ includeInactive: false })`, el actual dado de baja se agrega con la marca "Inactivo") y Almacén
  (`WarehousePickerInput`) editables y obligatorios solo con la orden en DRAFT y `canEdit`; fuera de DRAFT, de solo lectura. El
  PATCH lleva solo lo que cambió. Lógica pura en `purchaseOrderEdit.ts`: `isDraftPurchaseOrder`, `supplierOptionsWithCurrent`,
  `purchaseOrderPartyChanges` y `partyErrorField` (404/422 sin campo → bajo Proveedor o Almacén si cambió uno solo; 409 y
  los demás, al aviso del `Form`).
- Empacar (`PackModal.tsx`, Lote 13: archivo propio; `batch` = `publicId`, `number`, `clientName`, `rowVersion`): Tipo de servicio
  y de paquete ofrecen "Predeterminado de la compañía ({etiqueta})" solo si `useTenantSettings` trae `defaultServiceType`/
  `defaultPackageType`; si no (o mientras carga), la opción vacía es "Elija el tipo de …" y el campo es obligatorio ('Elija el
  tipo de servicio.'/'Elija el tipo de paquete.'). Lo abren la acción de fila "Empacar" de la lista y la ficha.
  `{packing && <PackModal batch={packing} onClose={() => setPacking(null)} />}`
- Recolección y empaque (`/warehouse/pick-batches`, `PickBatchListScreen`; maqueta `picking()`, Lote 13): pestaña Recolecciones
  (primera) y Reabasto (`?tab=replenish`, sin cambios). Con `warehouse.pick`, dos paneles en `SplitPane storageKey="pick-batches"`
  (60/40; bajo 900 px, Recolección arriba y la lista abajo); sin él, solo la lista a todo el ancho.
  - `CollectPanel` (`onCollected?(batch)`): el antiguo modal "Nueva recolección" llevado a la pantalla. Almacén (preelegido si la
    compañía tiene uno solo) y rejilla de líneas en `DataTable` (`pagination={false}`, `exportable={false}`, tarjetas con el panel
    < 560 px; sin orden por columna: es captura): Producto (del almacén, con disponible, del dueño de las otras filas; pista "N
    disp."), Cantidad, Posición (`BinPickerInput` con `options`: SOLO las posiciones donde el producto —y el lote elegido— tiene disponible
    recolectable, "A-01 · A · 8 disp.", en el orden FEFO del servidor y la primera "Sugerida"; deshabilitada sin producto; se quita
    sola si deja de aplicar al cambiar producto o lote; pista "FEFO: A-01"; vacía = "Automático (FEFO)" del servidor), Lote (solo
    LOT/SERIAL; la columna aparece si alguna fila lo necesita), Series (solo SERIAL: botón "Series (n)" con modal), papelera.
    Siempre una fila vacía al final (hasta 100 líneas); "Recolectar (bajar de inventario)" = un solo POST sin las filas vacías;
    "Limpiar" deja una fila vacía (el almacén se queda). Al grabar: toast, líneas limpias y la nueva resaltada en la lista (no navega).
  - `collectForm.ts` (puro): `CollectLine`, `EMPTY_COLLECT_LINE`, `isBlankLine`, `needsTrailingBlank`, `compactPickLines(lines)` →
    `{ lines, indexMap }`, `buildCollectBody(values)` → `{ body, indexMap }`, `remapCollectErrors(err, indexMap)` (`lines[k].x` del
    servidor → `lines.<fila>.x`; `lines[k]` sin campo → la cantidad de la fila), `ownerFilterFor(lines, i)`, `collectSchema(t,
    issueText)` (con `pickLineIssues`, `pickDuplicateAcrossLines`, `firstOtherOwner`), `fefoCandidates`/`fefoBinSuggestions`/
    `fefoBinOptions`/`fefoAvailable(balances, lotId?)` (réplica de `PickBatchRules.Eligible` sobre `useInventoryBalances({ onlyAvailable: true })`).
    ```tsx
    const { body, indexMap } = buildCollectBody(values)
    try { await create.mutateAsync(body) } catch (err) { throw remapCollectErrors(err, indexMap) }
    ```
  - `PickBatchesPanel` (`highlight?` = publicId recién creado: fondo de flujo y página 1): filtros dentro del panel (Recolectada,
    Estatus, Producto, No. de envío, No. de factura, Incluir eliminadas) + `QBox`; tabla de servidor Número (con chip), Productos
    ("SKU ×cant"), Envío y factura, Cliente, Recolectada (tarjetas con el panel < 640 px); acciones de fila con ícono Empacar
    (`IconBox`) y Eliminar (`IconTrash`); clic en la fila = `PickBatchDetailModal`.
  - `OrderNumberFilter` (`label`, `value`, `onChange`): texto libre con sugerencias de números de orden existentes
    (`GET /pick-batches?orderNumber=&take=20`, 250 ms). `<OrderNumberFilter label={t('…orderNumber')} value={v} onChange={setV} />`
  - Ficha: `PickBatchDetailBody` (`batch`, `variant?: 'screen' | 'modal'`: etapas, resumen y líneas) + `PickBatchDetailActions`
    (`batch`, `onPack`, `onDelete`: Eliminar y Empacar con sus guardas), usados por `PickBatchDetailScreen` (la ruta
    `/warehouse/pick-batches/:publicId` se conserva) y `PickBatchDetailModal` (`publicId | null`, `onClose`; no se cierra mientras
    Empacar o Eliminar están abiertos encima). `DeletePickBatchDialog` (`batch | null`, `onClose`, `onDeleted?`): confirmación con
    el aviso de la orden si está empacada; 409 recarga ficha y lista. Puras en `pickBatchView.ts`: `PICK_BATCH_STATUS_DOMAIN`,
    `canDeletePickBatch`/`usePickBatchCanDelete` (empacada = además orders.cancel), `batchProductsText`, `orderNumberSuggestions`.
    `<PickBatchDetailModal publicId={detail} onClose={() => setDetail(null)} />`
- Orden de las listas paginadas del almacén (Saldos, Kárdex, Productos, Órdenes, Órdenes de compra, Recibos, Recolecciones,
  colas de tareas): sus endpoints solo aceptan `skip/take`, sin parámetro de orden. Llegan en el orden del servidor y, como
  toda tabla de la app, sus columnas llevan `sortValue` (Fase 11: toda columna con dato se ordena por clic en el encabezado);
  ahí el orden es en el cliente y reacomoda solo la página visible. Si un endpoint gana `sort`, se cambia a `sortable` + `onSort`.
- `lineRules.ts`: reglas puras de captura de líneas (réplica de `ReceiptRules`/`PickBatchRules`/`CycleCountRules`):
  `receiptLineIssues`, `countLineIssues`, `countLotIssue`, `pickLineIssues`, `pickDuplicateAcrossLines`, `firstOtherOwner`
  devuelven `{ field, code, params }` que se traducen con `t('warehouse.lineRules.<code>', params)` (mensaje exacto del manual 06)
  y se ponen bajo el campo con `ctx.addIssue` en zod. `parseSerials` (una serie por renglón o separadas por coma),
  `remapProblemFields(err, rename)` (renombra campos de un `ApiError`, p. ej. `lines[0].countedQty` → `countedQty`),
  `lineErrorsByIndex(err)`, `formatNumber/formatDate/formatDateTime` y `useDebounced` (búsqueda libre que va al API). Pruebas en `lineRules.test.ts`.

- **Convertir a serie** (Lote F17, Rentas F-R1; servidor Lote 26, manual 06 §2.1): botón en la cabecera de `ProductDetailScreen` solo
  con `inventory.manage` + `inventory.adjust`, WMS_LOTSERIAL y `canConvertToSerial(product)` (sin seguimiento y con existencia).
  | Pieza | Props / firma | Uso |
  |---|---|---|
  | `ConvertToSerialModal` (`ConvertToSerialModal.tsx`) | `open`, `product: ProductDetailDto`, `onClose` | una caja por posición con existencia (`useInventoryBalances` con `includeZero=false`) para capturar tantas series como unidades en mano (una por renglón, se pueden pegar varias líneas o separadas por coma), contador "n de m", repetidas (en cualquier posición, sin distinguir mayúsculas), largas y conteo con el mensaje exacto del servidor; bloqueos (reservado 409, lote/sin posición/fraccionaria 422) antes de capturar; "Revisar y convertir" → confirmación de **neto cero** (motivo "Conversión a serie") → `useConvertToSerial()`; los 400/409/422 del servidor vuelven a la captura tal cual |
  Puras en `serialConversion.ts`: `canConvertToSerial`, `conversionPlan(sku, balances)` → `{ positions, blockers }`, `capturedSerials`,
  `conversionIssues(positions, texts)` → `{ byBin, first, total, captured }` (códigos para `warehouse.convertSerial.errors.<code>`),
  `conversionBody(positions, texts, notes, rowVersion)`, `CONVERSION_LIMITS`. API (`api.ts`): `useConvertToSerial()` →
  `mutateAsync({ publicId, body })` (deja la ficha en caché e invalida la existencia) e `invalidateStock(qc)` (lo que depende de la
  existencia, para escrituras de otros módulos que mueven inventario, p. ej. Rentas).
  ```tsx
  {canConvert && canConvertToSerial(product) && <button className="btn" onClick={() => setConverting(true)}>{t('warehouse.convertSerial.button')}</button>}
  <ConvertToSerialModal open={converting} product={detail} onClose={() => setConverting(false)} />
  ```
- `isPickableZone` (`collectForm.ts`) excluye también la zona `RENTAL` (espejo de `PickBatchRules.IsPickableZone`, Lote 27).

## Rentas (`src/features/rentals`, Lote F17 — Rentas F-R1)
Submódulo de Almacén (servidor: manual 11). Rutas `/warehouse/rentals` (lista; `?status=`, `?clientPublicId=`, `?dueWithinDays=`,
`?overdue=true`, `?search=` se leen una vez; `?rental=<publicId>` —"Revisar" del aviso `RENTAL_DUE`— abre la ficha) y
`/warehouse/rentals/:publicId` (ficha), ambas con `rental.view` + `RENTAL_EQUIPMENT`; ítem "Rentas" de Almacén justo antes del
Kárdex. "Vencida" / "por vencer" es un dato calculado del servidor (`daysToPickup`, `isOverdue`), nunca un estatus.
| Pieza | Props / firma | Uso |
|---|---|---|
| `RentalListScreen` / `RentalDetailScreen` | pantallas (default) | lista paginada en el servidor con filtros Estatus, Cliente, "Vencen en (días)", "Solo vencidas" y `QBox` (al API), columnas ordenables, `StatusChip`, `DueChip` y Exportar (`exportRentals`); ficha con acciones según las capacidades del DTO (`canEdit`/`canSchedule`/`canDispatch`/`canExtend`/`canCancel`) y el permiso (`rental.manage`; Extender `rental.extend`), datos, equipos (inactivos atenuados), extensiones e historial (`StatusHistory` de `RENTAL`) |
| `DueChip` | `rental` (`statusCode`, `daysToPickup`, `isOverdue`) | "Vencida hace N días" (rojo), "Se recoge hoy" / "Vence en N días" (ámbar, ≤ 7), "En N días" (neutro); sin renta abierta "—" |
| `RentalFormModal` | `open`, `rental: RentalDto \| null` (null = alta en Borrador), `onClose` | encabezado (cliente, localidad PROPIA del cliente, contacto, almacén de origen, fechas, contrato, transporte, notas); en el alta también `EquipmentPicker` y la lista de equipos que van en el mismo POST; en la edición el PATCH solo con lo que cambió (`rentalPatchBody`), cliente fijo, almacén solo sin equipos, fechas solo sin extensiones |
| `EquipmentPicker` | `warehousePublicId`, `warehouseCode?`, `excluded: ReadonlySet<string>` (claves `serialKey`), `onAdd(items)` (si lanza, conserva lo elegido), `busy?` | selector de equipos por serie: `ProductPicker` (propios con disponible en el almacén; si no es SERIAL, el mensaje exacto del servidor), series DISPONIBLES del almacén en zonas que se rentan (`isPickableZone`), casillas + buscador (Enter con la serie exacta la elige), sin repetir, tarifa opcional común (`RateFields`). No es un `<form>`: va al lado del `<Form>` |
| `RateFields` | `value: RateDraft`, `onChange`, `error?`, `defaultCurrency?`, `required?`, `disabled?` | frecuencia (Diaria, Semanal, Mensual, Fija; vacía = sin tarifa), monto y moneda (la de la compañía si vacía) |
| `RentalStatusActionModal` / `RentalExtendModal` / `RentalRateModal` / `AddEquipmentModal` (`RentalDialogs.tsx`) | `kind: 'schedule' \| 'dispatch' \| 'cancel'`, `rental`, `onClose` / `rental`, `onClose` / `rental`, `line`, `onClose` / `rental`, `onClose` | confirmación con comentario (va al historial); extensión (nueva fecha, motivo, tarifa opcional para los equipos elegidos: solo los que cambian); tarifa de un equipo antes del despacho; agregar equipos. Todos muestran el error del servidor tal cual y no se cierran |
Hooks (`api.ts`): `useRentals(query)`, `exportRentals(query)`, `useRental(publicId)`, `useRentalExtensions(publicId)`,
`useClientLocations(clientPublicId)` (`/locations?clientId=&includeShared=false`, 403 sin sacar), `useClientContacts(clientPublicId)`,
`useCreateRental()` y `useRentalAction()` → `mutateAsync({ action: 'patch' | 'addLines' | 'removeLine' | 'setRate' | 'schedule' |
'dispatch' | 'cancel' | 'extend', publicId, … })`: dejan la ficha en caché e invalidan lista, extensiones, historial, "Necesita tu
atención" y (las que reservan o mueven series) la existencia. `useFrequencyOptions()` / `useFrequencyLabel()`
(`useFrequencyOptions.ts`). Puras en `rentalRules.ts`: `rentalFiltersFromUrl`, `rentalListQuery`, `parseDueDays`, `dueState`,
`dueLabel`, `datesIssue`, `extensionIssues`, `rateIssue`, `rateInput`, `rateChanged`, `rateDraftOf`, `addEquipment`,
`equipmentLines`, `scannedSerialIssue`, `serialKey`, `lineState`, `activeLines`, `createRentalBody`, `headerValuesOf`,
`rentalPatchBody`, `extendBody` (códigos para `rentals.errors.<code>`: en español, el mensaje exacto del servidor).
```tsx
<EquipmentPicker warehousePublicId={wh} warehouseCode="ALM-01" excluded={new Set(lines.map((l) => serialKey(l.serialNumber)))} onAdd={add} />
{statusAction && <RentalStatusActionModal kind="dispatch" rental={rental} onClose={() => setStatusAction(null)} />}
```

### Devoluciones, proceso y reportes de rentas (Lote F18 — Rentas F-R2)
Rutas (todas `rental.view` + `RENTAL_EQUIPMENT`): `/warehouse/rental-returns` (ítem "Devoluciones de renta", order 120; `?reason=`,
`?clientPublicId=`, `?rentalPublicId=`, `?from=`, `?to=`, `?early=true|false`, `?search=` se leen una vez), `/warehouse/rental-returns/:publicId`
(ficha), `/warehouse/rental-processes` (ítem "Proceso de equipos", order 130; `?status=`, `?open=true|false|all` —abiertos por defecto—,
`?warehousePublicId=`, `?search=`) y `/warehouse/rental-reports` (sin ítem; dentro pide `analytics.view` + ANALYTICS con `ModuleGate`;
`?view=<id>` abre una vista). El Kárdex sigue siendo el último de Almacén (order 120 desde el 2026-10-06: Devoluciones y Proceso de equipos ya no tienen ítem propio en el menú; son pestañas de Rentas, `RentalTabs` con el `Tabs` del kit, y `nav.alsoActive` + `isNavActive` dejan marcado el ítem Rentas en esas pantallas).
| Pieza | Props / firma | Uso |
|---|---|---|
| `RentalTabs` | `current: 'rentals' \| 'returns' \| 'processes' \| 'reports'` | franja `.seg` de enlaces (no `?tab=`) entre las cuatro pantallas del submódulo, `aria-current="page"`; "Reportes" solo con `analytics.view` + ANALYTICS |
| `RentalReturnModal` | `rental: RentalDto`, `onClose` | "Registrar devolución" (`rental.return`, `canRegisterReturn(rental)`): fecha (hoy, `max` hoy, `min` inicio), motivo (`RentalReturnReason`; "Otro" exige notas), notas, costo de recogido y moneda, destino común (almacén + posición, sin zona `RENTAL`) y por equipo pendiente: incluir, condición (`RentalReturnCondition`), posición propia, "¿Pasa por proceso?" y notas. Mensajes del servidor; no se cierra si el API rechaza |
| `RentalReturnListScreen` / `RentalReturnDetailScreen` / `RentalProcessListScreen` / `RentalReportsScreen` | pantallas (default) | lista paginada en el servidor con filtros y Exportar; ficha con renta ↔ devolución y proceso por equipo; cola con Avanzar / Completar / Dar de baja / Historial; vistas, indicadores y gráfico de rentas del motor de Análisis |
| `AdvanceProcessModal` / `CompleteProcessModal` / `ScrapProcessModal` / `ProcessHistoryModal` (`ProcessDialogs.tsx`) | `process: RentalProcessDto`, `onClose` | avanzar a un estatus habilitado no terminal (sugiere el siguiente; el 422 del motor sale tal cual), completar con traslado opcional en el mismo almacén, baja con confirmación escribiendo la serie (además `inventory.adjust`: sin él la acción no se pinta), historial `RENTAL_PROCESS` |
| `ReportResultTable` (`features/analytics/ReportResultTable.tsx`) | `result: ReportRunResultDto`, `name`, `loading?`, `emptyText?` | pinta el resultado de `POST /analytics/reports/{id}/run` tal cual (columnas del servidor, texto por tipo con los formatos de la compañía, totales en `SummaryBar`); no recalcula. Puras en `reportResult.ts`: `reportCellText`, `reportSortValue`, `reportTotalsItems` |
Hooks (`rentals/api.ts`): `useRentalReturns(query)`, `exportRentalReturns`, `useRentalReturn(publicId)`, `useCreateRentalReturn()` →
`mutateAsync({ publicId, body })`, `useRentalProcesses(query)`, `exportRentalProcesses`, `useRentalProcessAction()` → `mutateAsync({ action:
'advance' | 'complete' | 'scrap', id, body })` (invalidan rentas, devoluciones, procesos, vistas corridas, historial, aviso y existencia),
`useRentalSummary(días)` (En renta hoy / por vencer / vencidas: `total` de `GET /rentals` con `take=1`), `useRentalReports()` (vistas de
Análisis cuyas fuentes son `RENTAL_SOURCES`) y `useReportRun(id)` (rango "Todo", 500 filas). Puras en `returnRules.ts`: `pendingReturnLines`,
`canRegisterReturn`, `initialReturnLines`, `returnHeaderIssues`, `returnIssues` (códigos `rentalReturns.errors.*` = mensaje exacto del servidor),
`returnBody`, `isEarlyReturn`, `returnFiltersFromUrl`, `returnListQuery`, `processFiltersFromUrl`, `processListQuery`, `daysInProcess`,
`advanceOptions`, `suggestedAdvance`, `scrapConfirmed`; en `rentalRules.ts`: `summaryFilters`, `summaryCardOf`.
```tsx
<Can perm="rental.return">{canRegisterReturn(rental) && <button className="btn flow" onClick={() => setReturning(true)}>{t('rentalReturns.actions.register')}</button>}</Can>
{returning && <RentalReturnModal rental={rental} onClose={() => setReturning(false)} />}
<ReportResultTable result={run.data} name={view.name ?? ''} loading={run.isLoading} />
```

## Pulso del día por paneles (`src/features/analytics`, Lote F8a)
No es núcleo, pero es el contrato para que un lote posterior (F3, F5, 7C) agregue un panel sin tocar la pantalla.
- El servidor decide qué ve cada quien: `GET /api/v1/analytics/pulse` → `PulseDto { panels, indicators, charts, hasPersonalLayout,
  canOrganizeCompany }` solo con los paneles cuyo permiso `pulse.*`, permisos de datos y módulo tiene el usuario (incluidos los
  ocultos, `isVisible=false`, para el modo Organizar). La pantalla pinta EXACTAMENTE `shownPanels(panels)` (orden `sortOrder`, sin
  ocultos ni claves desconocidas) con el registro; nunca monta un panel a mano ni vuelve a mirar permisos del panel.
- Registro `PULSE_PANELS` (`pulsePanels.tsx`): `{ key, titleKey, render(ctx), hasContent(ctx), items?, pinnable? }` para `INDICATORS`
  (río, `PulseSections.tsx`), `CHARTS` (grilla), `WAREHOUSE` (`WarehousePulsePanel`), `ACTIVITY` (`ActivityPanel`),
  `ATTENTION` (Lote 14, `AttentionPanel`: "Necesita tu atención", `pulse.attention`, orden 5) y `WAREHOUSE_DAY` (Lote 15,
  `WarehouseDayBand`: franja "Almacén hoy", `pulse.warehouse` + `inventory.view` + WMS_LOTSERIAL, orden −10, `pinnable`).
  `ctx = { pulse, indicators, charts }` con los elementos ya visibles y ordenados (`shownItems`). Un panel nuevo = su clave en
  `PULSE_PANEL_KEYS` (`pulseLayout.ts`, espejo de `PulsePanels` del dominio) + su entrada aquí + su título en i18n:
  ```tsx
  ORDERS_RIVER: { key: 'ORDERS_RIVER', titleKey: 'analytics.pulse.panels.ORDERS_RIVER', hasContent: () => true,
    render: () => <OrdersRiverPanel /> },
  ```
- Hooks (`api.ts`): `usePulse(enabled = true)` (clave `PULSE_QUERY_KEY`, 403 sin redirigir), `useSaveLayout(scope: 'mine' | 'company')`
  → `mutateAsync(PulseLayoutRequest)` = `PUT .../pulse/layout?scope=` (pone el Pulso devuelto en caché e invalida), y
  `useResetMyLayout()` = `DELETE .../pulse/layout/mine` (invalida).
  ```tsx
  const save = useSaveLayout('mine')
  await save.mutateAsync(buildLayoutRequest(state))   // todos los paneles y elementos, orden = índice × 10
  ```
- "Necesita tu atención" (Lote 14, D6): `useAttention()` = `GET /analytics/attention` (`staleTime: 0`, 403 sin redirigir: el
  panel no se pinta) → `{ total, items (5 más antiguos), groups }`. Cada ítem trae `code`, `tone`, `params` (cadenas), `route` +
  `query` ("Revisar") y `sinceUtc`; cada grupo, su `total`, `route` + `query` ("Ver todos (N)"). Sin pendientes: "Todo en orden".
  El texto de un tipo nuevo de aviso = `analytics.attention.items.<code>.*` en i18n + su rama en `attentionRowText`
  (`attention.ts`, pura: `attentionHref`, `attentionToneClass`, `formatSigned`); uno desconocido se pinta con su código. Tipos con
  texto: `INVENTORY_DISCREPANCY` (Lote 14) y `RENTAL_DUE` (Lote F17: "Renta REN-… vencida / se recoge hoy / vence en N días",
  cliente · localidad · almacén, Recogido, Equipos y Días vencida; "Revisar" abre `/warehouse/rentals?rental=`).
  Estilos `.inbox`/`.work.tone-*` de la maqueta en `pulse.css` ("Revisar" baja bajo el texto a 480 px).
  ```tsx
  const text = attentionRowText(item, t, lang)        // { title, detail, figures, since, reviewLabel }
  <Link className="btn sm" to={attentionHref(item.route, item.query)!} aria-label={text.reviewLabel}>{t('analytics.attention.review')}</Link>
  ```
- `<PulseOrganizer scope pulse onClose />`: modo Organizar (copia local; ▲ ▼, ojo "Ocultar/Mostrar", asa con ↑/↓ y arrastre
  HTML5 nativo con ratón —con `(pointer: coarse)` solo botones—; "Listo" = un solo PUT y toast "Pulso guardado"; error → `title`
  del ProblemDetails en el toast). Los indicadores se ofrecen en una lista por línea de módulo (h3 + ayuda
  `organizer.linesHint`) y solo se mueven dentro de su línea. Lógica pura en `pulseLayout.ts`: `sortPanels`, `sortItems`,
  `shownPanels`, `shownItems`, `initOrganizer` (indicadores ya agrupados por línea), `moveEntry` (no cruza de línea),
  `sameLine`, `toggleEntry`, `buildLayoutRequest`, `moduleGroup` (BusinessModule → grupo del menú e ícono).
- **Indicadores por línea** (Lote 15, D8): `indicatorLines(items)` → `[{ group: 'ops' | 'warehouse' | 'money', items }]` en el
  orden del menú (`INDICATOR_LINE_ORDER`: Operación, Almacén, Contabilidad), solo las líneas con algo y dentro el orden recibido.
  `IndicatorsRiver` conserva el h2 "Tus indicadores" y pinta un `div.pulse-line` por línea con su `StreamLabel level={3}`
  (nunca un h2 "Almacén": los recorridos buscan la sección con h2 "Almacén" del panel Almacén) y su `.river`; el nodo ya no
  repite el módulo (solo el rango).
  ```tsx
  {indicatorLines(indicators).map((l) => (
    <div key={l.group} className="pulse-line"><StreamLabel icon={<Icon />} level={3} tone="wh">{t(`nav.groups.${l.group}`)}</StreamLabel>…</div>
  ))}
  ```
  `StreamLabel` props: `icon`, `children`, `id?`, `level?: 2 | 3` (2 por defecto), `tone?: 'flow' | 'wh' | 'money'` (color del ícono).
- **`<ChartVisual chartType points isMoney name? emptyText? size? unit? tooltipLabel? />`** (`ChartVisual.tsx`): el ÚNICO
  dibujo de gráficos (Pulso, Análisis → Gráficos, vista previa del editor). **Siempre gráfico** (Lote 15: no hay respaldo a lista
  con pocos puntos); sin puntos, `emptyText` (por defecto `analytics.charts.noData`). Barra, línea (puntos visibles con ≤ 12
  puntos: un solo día se ve), dona (total al centro, compacto si es largo: `donutCenter`) y pastel (una rebanada sola sin hueco).
  Tooltip con la fecha larga si la etiqueta es un día 'YYYY-MM-DD' (eje en corto) y el valor formateado; `unit` = nombre de la
  serie en el tooltip. `size="mini"`: sin ejes, rejilla ni leyenda, 44 px de alto por CSS, `minPointSize` 2 (un día en 0 se ve).
  Cada punto `{ label, key?, value, color? }` puede traer su color. Envoltorio `div.pulse-chartbox[role=img]` con
  `aria-label` "{nombre}. {etiqueta}: {valor}; …" y `data-chart-kind`/`data-points` para pruebas.
  ```tsx
  <ChartVisual chartType={chart.chartType} points={chart.points} isMoney={chart.isMoney ?? false} name={chart.name} />
  <ChartVisual chartType="BAR" size="mini" points={days.map((d) => ({ label: d.date, value: d.units }))} isMoney={false} unit={t('…')} />
  ```
- "Tus gráficos": como mucho **2 por fila** (`PULSE_CHART_COLUMNS` en línea sobre `.pulse-charts`:
  `minmax(min(100%, max(380px, calc(50% - 8px))), 1fr)`), una columna por debajo de 776 px; Análisis → Gráficos conserva su grilla.
- **Franja "Almacén hoy"** (Lote 15, D1–D5; `WarehouseDayBand.tsx`, sin props): h2 "Almacén hoy · últimos 7 días" (nunca
  "Almacén" a secas: los recorridos buscan ese h2 del panel Almacén) con el selector de almacén, y 4 `.node.wh` unidas por
  `.pipe.wh` (violeta): Unidades recibidas, Unidades de salida, Conteos con diferencia (número = HOY, texto "7 días: N",
  `ChartVisual size="mini"` con 7 barritas —la última es hoy; tooltip "Hoy, …"/fecha larga y cantidad—) y Productos bajo mínimo
  (al final, "en este momento", sin gráfico). Naranja (`.node.wh.alert`: borde y número) según `countsAlert`/`belowMinAlert` del
  API. La tarjeta es un enlace (`.node-link`) al detalle filtrado; las barritas quedan encima (`.wh-mini`, z-index) y solo
  muestran. Datos: `useWarehousePulseDays(warehousePublicId)` = `GET /inventory/pulse/days?days=7[&warehousePublicIds=]`
  (`WAREHOUSE_DAY_DAYS` = 7 fijo; 403 sin redirigir → "—"; `staleTime` 60 s, se repite cada 5 min; lo invalidan las mutaciones
  de inventario: `warehouseKeys.pulseDays` en `STOCK`). Lógica pura en `warehouseDay.ts`: `warehouseDayCards(dto, wh)` →
  `[{ key, today, total, points, alert, href }]`, `warehouseDayHref(key, {from,to}, wh)` (Kárdex `types=RECEIPT` o
  `types=ISSUE&types=CROSSDOCK` con `from`/`to`; Conteo `status=RECONCILED_VARIANCE`; Productos `kpi=low`; todos con
  `warehousePublicIds` si hay almacén) y `warehouseDayRange(dto)`.
  ```tsx
  const cards = warehouseDayCards(useWarehousePulseDays(wh).data, wh)
  <Link className="node-link" to={cards[0].href}>…</Link>
  ```
- **Almacén compartido** (D5): `useWarehouseFilter()` (panel Almacén y franja) lee y cambia UN valor por compañía y usuario con
  `useStoredWarehouseFilter(key)` (`warehouseFilterStore.ts`: localStorage `teikem.pulse.warehouseFilter.{tenant}.{user}` +
  `useSyncExternalStore`; misma referencia mientras no cambie; si no se puede escribir, vale en la sesión). Cambiar el almacén en
  uno lo cambia en el otro; la franja solo toca `warehousePublicId` (conserva la categoría o el producto del panel).
  ```tsx
  const { filter, setFilter } = useWarehouseFilter()
  setFilter({ ...filter, warehousePublicId: e.target.value || null })
  ```
- **Encabezado fijo** (D6/D7, ajustado el 2026-10-05 por decisión del dueño; solo en "Pulso del día": raíz `wrap pulse pulse-home`;
  Indicadores y Gráficos usan `.wrap.pulse` sin fijar nada): la cabecera completa va en `.pulse-pin-wrap` (fija con `.pinned`, que
  falta al organizar porque la `.orgbar` ya es fija) y contiene la fila `.pulse-pin-head` (h1 con la fecha + botones "Organizar") y
  `.pulse-greet` (saludo y chip). **Ninguna sección se fija**, ni la franja "Almacén hoy". Alto medido con `useElementHeight` en
  `--pulse-head-h` y `--pulse-pin-h` (`scroll-margin-top` de lo que se desplaza: el foco no queda tapado). Fondo = `var(--app-bg)`
  fijo al viewport (opaco, sin corte). Celular (≤ 720 px): franja compacta 2×2 (número y barritas, sin texto pequeño ni "· últimos 7
  días"); alto ≤ 560 px (acostado): el encabezado no se fija.
- Gráficos "de la compañía" (Lote 15, D9/D14): `isCompanyChart(dto)` (`definitions.ts`: no es de sistema y no tiene dueño) →
  chip `analytics.charts.companyBadge` en Análisis → Gráficos; Editar/Eliminar salen con `canEdit` del API (`analytics.manage`)
  y la confirmación avisa que, borrado, no vuelve (`deleteCompanyBody`).
- Vista previa del editor (`chartPreview.ts`) replica el motor del Lote 15: barra/dona con SUM o COUNT piden todos los grupos
  y juntan el resto en "Otras" (`foldOthers`: con más de 8, los 7 mayores + "Otras", clave `OTHERS_KEY` = '$others'; la
  etiqueta la pasa la pantalla con `analytics.charts.others`); agrupar por fecha usa el día LOCAL (`localDayOf`).
- Estilos propios en `pulse.css`, todos bajo `.pulse` (`.streamlabel` —`.line` para el h3 de línea, tonos `.flow|.wh|.money`—,
  `.pulse-line`, `.river`, `.node.flow|.money`, `.node .spark` —barra de segmentos `<i style={{ height: '40%' }} />` del color
  del nodo—, `.pipe`, `.pulse-charts`, `.pulse-chartbox(.mini)`, `.orgbar`, `.orgrow`, `.orghint`, `.orgline-h`, la franja
  `.wh-band`/`.wh-river`/`.node.wh(.alert)`/`.pipe.wh`/`.wh-mini` y las filas fijas bajo `.pulse-home`): río que envuelve bajo
  980 px y una columna a 480 px (la franja, 2×2).
- Indicadores y Gráficos (Fase 10): el editor (`DefinitionEditor`) comparte en "Compartido" con usuarios (`admin.users`) y
  con roles (`useRoles()` de `features/system/api`); cada `ShareDto` lleva `userId` o `roleId`. Solo en gráficos: sin
  selector de módulo (sale de la fuente) y con `<ChartPreview …valores del formulario isMoney />` (`ChartPreviewPanel.tsx`):
  `planChartPreview` + `chartPreviewPoints` (`chartPreview.ts`, lógica pura) sobre `POST /analytics/reports/{fuente}/preview`
  vía `useChartPreview(req)`. La tarjeta de gráfico lleva el rango en línea (`my-date-range`) y un solo switch (`my-pulse`);
  la de indicador sigue con el diálogo `DefinitionRangeModal` y sus dos switches.

## Ajustes de la compañía (`src/features/system`, lote F9)
`/system/settings` (`TenantSettingsPage`, `admin.tenant` + SYSTEM; maqueta `ajustesScreen`): pestañas `.seg` en la cabecera con
`?tab=general|region|calendar|modules|ops|numbering|brand` (General = sin parámetro; `settingsTabFromParam`). Lote 251: `numbering` =
Numeración de los documentos (`settings/NumberingTab.tsx`, hooks en `settings/numberingApi.ts`, puras en `settings/numbering.ts`): una `DataTable`
por grupo con controles en las celdas; el estado de las filas va en un contexto y las columnas quedan estables (`DataTable` pinta cada celda como
componente con la función de la columna: unas columnas nuevas en cada tecla vuelven a montar los controles y se pierde el foco). El ejemplo en
vivo sale de `POST /tenant/numbering/preview` (el analizador de patrones no se duplica en TypeScript). Sin `admin.tenant` todo
queda de solo lectura (`<fieldset disabled>`, sin botones de guardar). Hooks en `tenantSettingsApi.ts`: `useFormatOptions`,
`useSaveTenantSettings` (deja el DTO en `catalogKeys.tenantSettings`: el proveedor de formatos y la marca cambian al instante),
`useHolidays`/`useHolidayAction`, `useModulesCatalog`/`useSetModule` (AAL2 lo resuelve el cliente), `useCapabilities`/
`useSetCapabilities`. Puras: `regionForm.ts` (`toRegionForm`, `previewSettings`, `regionRequestBody` —siempre el juego completo
de 13 campos—, `formIsCustom`, `allowedLists`, `TIME_ZONES`, `PHONE_MASKS`), `tenantCalendar.ts` (máscara de días
laborables, `nextWorkDay`, feriados "cada año"), `tenantModules.ts` (`dependencyOff`, `enabledDependents`) y
`settings/operations.ts` (`capabilityAllowed`, `recvSummaryRows`). Para abrir una pestaña desde otra pantalla:
`<Link to="/system/settings?tab=region">…</Link>`.

## Seguridad y auditoría (`src/features/system`, lote F10)
`/system/audit` (`AuditScreen`, `admin.audit` + SYSTEM; maqueta `auditoriaScreen`): pestañas `.seg` en la cabecera, Actividad
(sin parámetro) y Sesiones y MFA (`?tab=sessions`, `auditTabFromParam`; Ajustes → General abre `/system/audit?tab=sessions`).
- Hooks en `auditApi.ts`: `useActivity(query)` (`GET /audit/activity`, `keepPreviousData`), `fetchAllActivity(query)` (todo lo
  filtrado con `fetchAllPages`), `useCompanySessions()` (`GET /audit/sessions`: todas las sesiones de la compañía, `isCurrent`),
  `useRevokeCompanySession()` → `mutateAsync(id)` y `useRevokeOtherSessions()` → `{ revoked }` (`admin.users`; la segunda con
  AAL2, la resuelve el cliente); ambas invalidan sesiones y actividad (`auditKeys`). La política usa `useTenantSettings` +
  `useSaveTenantSettings` (PUT parcial).
- Puras en `audit/auditView.ts`: `activityQuery(filtros, skip, take, zona?)` (días locales → `from`/`to` UTC, `to` = medianoche
  del día siguiente), `activityBadge(row)` (`change` | `event` | `alert` por `typeCode`/`outcomeCode`, nunca por la etiqueta),
  `activityDetailParts(json, textos)` / `activityDetailText(row, textos)` ("Campo: antes → después"; sin `$key`),
  `sortRows(rows, sort, valor)` (orden local con vacíos al final: con paginación del servidor la tabla controla `sort`/`onSort`
  y ordena la página; la exportación ordena todo igual), `sessionLocation`, `reauthOptions`, `toPolicyValues`, `policyErrors`,
  `policyRequestBody` (solo lo que cambió).
- Un segmento usado como FILTRO (no como pestañas) va en `<fieldset className="aud-kind"><legend>` con botones `aria-pressed` y se
  anota con `useRegisterFilter`; "Exportar CSV" propio = `exportTable('csv', columns, filas, { title })` con las mismas columnas.
  ```tsx
  const { items } = await fetchAllActivity(activityQuery(filtros, 0, 200))
  await exportTable('csv', columns, sortRows(items, sort, sortValue), { title: t('system.audit.activity.fileName') })
  ```

## Patrones de pantalla (copiar de `src/kernel/ui/templates`)
Plantillas completas y compilables (no montadas en rutas) sobre clientes; textos en `examples.clients.*` (una pantalla real usa su
propia sección `clients.*`).
- `ListScreen.example.tsx`: cabecera `.head` con "Nuevo" (`<Can perm="clients.create">`) → `Filters` (uno va al API:
  `includeInactive`; otro filtra lo cargado: estatus de `useStatuses`) → `Panel flush` con `QBox` y `DataTable` (orden local,
  25 por página, `StatusChip`, acción "Dar de baja" con `perm` + `visible` por estatus) → `Modal` de alta con `Form` (zod, errores
  del servidor bajo el campo, strings vacíos → null en el request) → `ConfirmDialog` + `toast.success` + invalidación de la lista.
- `DetailScreen.example.tsx`: carga con `Spinner`, 404 con `EmptyState`; cabecera con identidad y acciones guardadas por permiso
  y por estado del DTO; `StatusPipeline` (transición por `POST .../status`); `Tabs`; pestaña con `Form` que guarda con
  `rowVersion` (409 → recarga la ficha) y campos deshabilitados sin permiso; pestaña con `DataTable` de hijos.
  En un PATCH el API lee `null` como "no cambiar": los textos se envían tal cual (`''` borra el valor; nunca `|| null`), y un
  campo que el API no permite borrar (p. ej. `creditLimit`) se valida en zod para no quedar vacío.

## Pruebas de extremo a extremo (`e2e/`)
Playwright (`playwright.config.ts`, proyectos `escritorio` y `movil` = Pixel 7 a 360 px de ancho) contra el API real (`API_URL`, por defecto
http://localhost:5000, con db-init hecho) y Vite en :5173: `npm run e2e`. El recorrido de cada lote va en `e2e/loteFN.spec.ts`
(pasos en español, `test.use({ locale: 'es-PR' })`), comprueba en móvil con
`expectNoHorizontalScroll(page)` que nada se sale del viewport (el shell recorta con overflow hidden, así que el `scrollWidth` del
documento no basta: se miden `.stage`/`.main`/`.bar` y cada elemento visible dentro; los contenedores con scroll horizontal propio,
`.seg`, se miden ellos mismos) y no deja cambios persistentes que rompan otra corrida. El CI lo corre en el job del backend después del smoke.

## Antes de devolver una pieza
`npm run check` en verde (tipos generados, tsc, oxlint, vitest, build). Si tocaste el kit: prueba unitaria y línea en este archivo.

## Clientes (`src/features/clients`, Lote F-A1)
Catálogo → Clientes (`/catalog/clients`, `clients.read` + CATALOG): maestro-detalle con `SplitPane` (`storageKey="clients"`) y selección en `?client=<publicId>`;
patrón de referencia para una lista con búsqueda al API y una ficha de paneles apilados.
- `api.ts`: `useClients(search, includeInactive)`, `useClient(publicId)`, `useNumberPreview(pattern, enabled)`, y escrituras que dejan en caché la ficha devuelta e
  invalidan `clientKeys.list`: `useCreateClient`, `useUpdateClientProfile`, `useUpdateNumberSettings`, `useTransitionClient`, `useSetClientActive`,
  `useSaveClientContact` (personas), `useSaveContactPoint` (medios de contacto de `CLIENT`/`CLIENT_CONTACT`).
- `clientRules.ts` (puro): `patternIssue`/`resolvePattern` (espejo de `NumberFormat`), esquemas zod espejo del servidor y los `build*Request` (vacío → null; PATCH del perfil
  manda el texto tal cual y `clearDefaultPickup`). Escribir teléfonos/correos exige `contacts.manage` **y** `clients.update`.
- Contratos: ver «Contratos del cliente (Lote F-A2)» abajo.

## Contratos del cliente (`src/features/clients`, Lote F-A2)
Sección de la ficha (`ClientContractsSection`, reemplaza al panel de solo lectura) con `Tabs` Contrato · Tarifas · SLA · Servicios especiales y un selector de contrato (por
omisión `currentContract`). Patrón de referencia para una ficha con varias pestañas de escritura, cada una con su permiso y sus errores del servidor.
- `contractApi.ts`: `useContract(publicId)`, `useRateComponents(publicId, includeHistory)`, `useSpecialServices(clientPublicId, includeHistory)`, `useSpecialServiceTypes()` (todas
  con `handleAccessDenied: false`: un 403 no saca de la ficha) y escrituras (`useCreateContract`, `useUpdateContract`, `useBillingMutations`, `useSetServiceLevels`,
  `useTransitionContract`, `useRateMutations`, `useSpecialMutations`). Las del contrato dejan la ficha devuelta en caché e invalidan la ficha y la lista del cliente
  (`billingSummary`); las de tarifas y servicios especiales invalidan su prefijo (`contractKeys.rates/specials`).
- `contractRules.ts` (puro): esquemas zod espejo del servidor, `buildContractPatch` (solo lo cambiado; fecha fin vacía → `clearEndDate`), `planBillingSave` (checks cambiados + montos
  solo con su check marcado), borrador del SLA (`slaRowsOf`, `buildSlaRequest`, `remapSlaErrors`: el servidor numera lo ENVIADO, el formulario lo MOSTRADO), `tierSchema`/`buildTierPatch`
  (`clearToUnit`), `buildSpecialCreate` (`typeId` o `newTypeName`), `defaultEffectiveDate` («hoy» = el día más reciente entre la compañía y el UTC del servidor, que rechaza fechas
  pasadas en versiones nuevas) y `rethrowRenamed`/`renameErrors` (un error `amount` del servidor sale bajo el campo `dispatchAmount`).
- `FormModal` (`contractUi.tsx`): `Modal` + `Form` con Cancelar/Guardar en el pie (`form={id}`), para los modales de tarifas, tramos, servicios especiales y nuevo contrato.
- Reglas que se repiten: las escrituras se pintan con `useCan('contracts.update') && contract.canEdit`; con un check del modelo de facturación apagado las filas existentes se ven sin
  escrituras; `409` de `rowVersion` → `invalidateQueries` del contrato y se conserva lo escrito (`resetOptions: { keepDirtyValues: true }`).
- **`useForm({ values, resetOptions: { keepDirtyValues: true } })` y `form.reset(x)`**: el `reset` explícito HEREDA `keepDirtyValues` y no limpia lo escrito (un número vacío queda como estaba);
  para descartar o tras guardar pasa `form.reset(x, { keepDirtyValues: false })`.

## Usuarios de portal y Cotizador del cliente (`src/features/clients`, Lote F-A3)
Dos piezas más de la ficha del cliente (no son las rutas `/portal/*`, que son del portal del cliente).
- **Usuarios de portal** (`ClientPortalPanel`, panel después de «Contratos»): solo se pinta con `portalusers.manage` **y** el módulo `CLIENT_PORTAL` (`useCan` + `useModule`, sin hooks
  condicionales); `portalApi.ts` (`usePortalUsers`, `usePortalMutations`: invitar, reenviar, suspender, reactivar, dar de baja). Invitar y reenviar son `[SkipIdempotency]` en el servidor
  (devuelven el token): **sin** `Idempotency-Key`; suspender, reactivar y dar de baja llevan una clave nueva por intento. `portalRules.ts` (puro): `inviteSchema` (espejo del servidor:
  correo obligatorio/válido/150, nombre 150, rol obligatorio), `buildInviteRequest`, `portalActions(user, clientActive)` (qué admite cada estatus; con el cliente de baja no hay reenviar ni
  volver a invitar, el servidor da 409) y `wasAddedWithoutLink` (cuenta que ya existía: queda ACTIVE sin enlace). **El token de la invitación nunca se muestra** (solo viaja en Development).
  El rol sale del lookup `PortalRole`; el estatus, de `StatusChip` con el dominio `PortalUserStatus`. «Volver a invitar» (fila DISABLED) abre el mismo modal con correo, nombre y rol precargados.
- **Cotizador** (`ContractQuoteTab`, quinta pestaña de «Contratos», sin selector de contrato: el servidor usa el vigente en `asOf`): `quoteApi.ts` (`useQuote`, `Idempotency-Key` por intento),
  `quoteRules.ts` (puro): `quoteSchema` (mismos textos que el servidor, incluido el par servicio/paquete repetido), `buildQuoteRequest` (COD y fecha vacíos → `null`), `remapQuoteErrors`
  (`lines[i].pieces` → `lines.i.pieces`; el par repetido `lines[i]` cae bajo el paquete de esa línea) y el desglose: **el servidor suma el despacho y el COD al total de la PRIMERA línea**,
  por eso la tabla muestra `lineSubtotal` (base + piezas extra) y el despacho, el COD y el total salen aparte. `baseSource`/`extraSource` (CONTRACT, GENERIC, NONE) se ven como chips; una línea
  sin tarifa base se avisa («No hay tarifa vigente para X / Y…», lo arma la pantalla: el servidor la cotiza en 0 sin error). Permiso `contracts.read`: son precios de CONTRATO y el servidor no
  los oculta por `orders.view_price`; el servidor responde 409 con cliente de baja (D39). Moneda: la del contrato usado (`useContract`).
- Patrón de formulario con líneas: `useFieldArray` + `<Field name={`lines.${i}.campo`}>`; los números del esquema van `z.number(msg).min(..).nullable()` y el `null` se rechaza en `superRefine`.

## Consignatarios (`src/features/consignees`, Lote F-B)
Catálogo → Consignatarios (`/catalog/consignees`, `locations.read`, módulo `CATALOG`). Decisiones: `docs/frontend/loteFB-decisiones.md`; manual: `docs/manual/frontend/fb-consignatarios.md`.
- `ConsigneeListScreen` (`.md` 280 px + ficha; lista de filas `.unrow`, sin `DataTable`: el API no pagina), `ConsigneeDetailPanel` (ficha, interruptores de estado y de factura repetida,
  `CustomFieldsForm entityType="LOCATION"`), `ConsigneeFormModal` (alta/edición; «Opciones de entrega» plegada), `ConsigneeImportModal` + `ImportTemplateEditorModal` (importación por CSV).
- `consigneeRules.ts` (puro): `consigneeSchema` (espejo de `LocationService`, mensajes del manual 02 §2), `buildCreateRequest` (tipo fijo `DELIVERY`, país `PR`), `buildPatchRequest`
  (solo lo cambiado + `rowVersion`; `makeShared`, `clearWindow`), `pickPhone`, `matchesConsignee`/`applyOwnerFilter` («Compartidos» por `isShared`), `templateIssues`/`templateSchema`
  (espejo de `ConsigneeImportMapping.ValidateColumns`), `buildTemplateCreate`/`buildTemplatePatch` (posición = orden de la fila; las ignoradas no se mandan), `standardTemplateRequest`
  («Formato estándar»: `name, code, line1, city, contactPhone`), `rowProblems`/`rowHasProblems` (vista previa).
- Teléfono = `ContactPoint` de la localización (`/contacts/LOCATION/{id}`): se escribe con `contacts.manage` **y** `locations.update`. Importación: `validate-file` (multipart, el `FormData` se
  sustituye en pruebas como en `TenantSettingsPage.test.tsx`) → `confirm` con `Idempotency-Key` estable por lote → o `discard`.
- Kit nuevo en este lote: `TextInput type="time"` ('HH:mm'; al API va 'HH:mm:00') e `IconPlus`/`IconUpload` (`kernel/ui/icons.tsx`, ya en el barril).
- Lote F-B2 (`docs/frontend/loteFB2-decisiones.md`): archivo CSV o `.xlsx` (lo lee el servidor; `inspect-file` da hojas, encabezados y muestras sin guardar; `validate-file` con `sheet`),
  editor propio `ConsigneeTemplateEditorModal` (el de `ImportTemplateEditorModal` queda para órdenes): «(No usar)» = `field: 'ignore'`, varios campos por columna, uniones con `part`/`separator`
  (`syncJoins`, `joinPreview`, `consigneeTemplateColumns`), cliente por defecto de la plantilla (`defaultClientPublicId`/`clearDefaultClient`, `rememberClient` al confirmar) y `contactName`
  del consignatario.

## Órdenes (`src/features/orders`, Lote F-C1)
Operación → Órdenes (`/orders`, `orders.view`, módulo `LTL_GROUND`). Decisiones: `docs/frontend/loteFC1-decisiones.md`; manual: `docs/manual/frontend/fc1-ordenes-alta.md`. Sub-lotes: F-C1 lista + alta detallada + entrega especial
(este); F-C2 expediente (edición y acciones); F-C3 entrada rápida e importación CSV.
- `api.ts`: `useOrders(query)`, `useOrder(publicId)`, `exportOrders(query)` (todo lo filtrado, de a 200, para `DataTable.exportRows`), `useCreateOrder()` (`POST /orders` con `Idempotency-Key`; `mutateAsync({ body, idempotencyKey })`),
  `useDeleteOrder()` (`DELETE /orders/{id}`, 204). `orderKeys` comparte prefijo con `warehouseKeys.orders`.
- `OrderListScreen` (filtros de la maqueta + Estatus; `DataTable` con `continuationRows`: una fila por tipo de paquete, la paginación cuenta órdenes), `OrderEntryForm` (alta detallada desplegable con «Ticket del envío», sin precio),
  `orderRules.ts` (puro: `buildOrderQuery`, `packageGroups`, `orderSchema` con los mensajes del servidor, `buildOrderRequest`, `remapOrderProblem`, `isCreditExceeded`, `duplicateInvoiceOf`).
- `ConsigneePicker` / `ConsigneePickerInput` (`features/consignees`): combobox sobre los consignatarios del cliente + compartidos con «dirección · pueblo» y «admite factura repetida»; el «+» abre `ConsigneeFormModal`
  (exige `locations.create`) y deja elegido el nuevo. `useSelectedConsignee(clientId, value)` da el elegido. OJO: un modal con `<form>` propio montado DENTRO de otro formulario hace subir su `submit` por el árbol de React
  (portal) y guarda el de afuera: el selector lo corta con `onSubmit={(e) => e.stopPropagation()}`.
- Guardar: `Guardar borrador` (`confirmNow=false`) / `Guardar y confirmar` (`confirmNow=true`). 422 `credit_exceeded` + `orders.credit_override` → `ConfirmDialog` y reenvío con `overrideCredit`; 409 `duplicate_invoice_confirmable` →
  modal y reenvío con `confirmDuplicateInvoice`. Cada intento lleva su propia `Idempotency-Key`.
- Kit nuevo: `DataTable.continuationRows` / `DataColumn.continuation` (prueba en `DataTable.test.tsx`) e `IconChevronRight` (`actionIcons.tsx`, en el barril: «abrir» del renglón de la maqueta).

## Expediente de la orden (`src/features/orders`, Lote F-C2)
`/orders/:publicId`. Decisiones: `docs/frontend/loteFC2-decisiones.md`; manual: `docs/manual/frontend/fc2-ordenes-expediente.md`. Patrón de ficha con acciones, edición en el propio panel y paneles laterales.
- `OrderDetailScreen` (cabecera con acciones + `StatusPipeline lateralOnly` + `.od-cols` 1fr/320 px), `OrderDetailPanel` (lectura o edición con un solo «Guardar cambios»), `OrderActionDialogs` (`CancelOrderDialog`, `AssignDriverModal`), `CreditOverrideDialog` (compartido con el alta), `OrderSidePanels` (COD, Cotización, Chofer, Campos personalizados, Contactos).
- `api.ts`: `useUpdateOrder` (PATCH), `useOrderQuote(id, enabled)`, `useConfirmOrder`, `useRepriceOrder`, `useCancelOrder`, `useOrderStatusChange`, `useAssignOrderDriver`, `useDrivers`; los POST llevan `Idempotency-Key` por intento y todo invalida ficha, listas, cotización e historial.
- `orderRules.ts`: `orderActionVisibility(order, abilities, assignable)` (permiso Y capacidad), `isAssignableOrder` (hasta IN_TRANSIT inclusive), `orderEditValues`/`orderEditSchema`/`orderPatchChanges`/`buildOrderPatch` (solo lo cambiado; `clearCod`; paquetes como reemplazo), `isConcurrencyConflict`.
- Kit nuevo: `ContactPointsPanel` (`features/contacts`; props `ownerEntity`, `ownerId`, `points`, `perms`, `onChanged`, claves de texto opcionales) que usan Clientes y Órdenes, y `useContactPoints`/`useContactPointActions`.

## Entrada rápida e importación de órdenes (Lote F-C3)
- `features/orders/OrderQuickEntry` (rejilla `.qg`/`.qk`), `OrderImportModal` y las reglas puras `orderQuickRules.ts` / `orderImportRules.ts`. El editor de plantillas `features/consignees/ImportTemplateEditorModal` acepta `kind="ORDER"` (textos `orders.import.*`, endpoint `/import-templates`).
- `IconBolt` e `IconForm` (`kernel/ui/screenIcons`); `ConsigneePicker` acepta `aria-label` y `clearable={false}`.

## Choferes y tarifas (`src/features/drivers`, Lote F-D1)
Catálogo → Choferes y tarifas (`/catalog/drivers`, `fleet.view`, módulo `CATALOG`). Decisiones: `docs/frontend/loteFD1-decisiones.md`; manual: `docs/manual/frontend/fd1-choferes.md`. Patrón de referencia para una lista maestra de 260 px con ficha de paneles (cada uno con su permiso), tarifas efectivo-fechadas con historial y una acción destructiva con efectos explicados.
- `DriverListScreen` (fórmula de pago arriba + `.drv-md` 260 px/ficha; sin `DataTable`: el API no pagina; selección en `?driver=`, sin ella el primero **y se queda ahí** aunque salga de la lista), `DriverDetailPanel` (Ficha, Licencias y certificaciones, Campos personalizados `DRIVER`, Contactos `DRIVER`, Tarifas, Viajes pagados, Dispositivos, Historial `DriverStatus`), `DriverProfilePanel` (campos editables con un solo «Guardar cambios»; **tres cosas distintas**: casilla «Activo» = deactivate/reactivate, «Disponibilidad» = `POST /status` ACTIVE↔UNAVAILABLE y «Eliminar chofer» = `DELETE` con `CommentDialog`), `DriverCreateModal`, `DriverDocumentsPanel`, `DriverDevicesPanel`, `DriverRatesPanels` (por entrega, por intento en celdas, por viaje), `DriverTripsPanel`, `PayPolicyPanel`.
- `api.ts`: `useDriverList(query)`, `useDriver`, `useDrivers(enabled)` (la lista de activos de Órdenes; antes vivía en `features/orders/api.ts`), `useDispatchZones`, `useLinkableUsers` (solo con `admin.users`), `useDriverRates(id, includeHistory)`, `useRateMutations`, `usePayPolicy`/`useUpdatePayPolicy`/`useAddAttemptLevel`, `usePayoutPreview` (la vista previa la calcula el SERVIDOR), `useDriverTrips`/`useTripMutations`, licencias y certificaciones (`useLicenseMutations`, `useCertificationMutations`).
- `driverRules.ts` / `rateRules.ts` (puros): `driverSchema` y `buildDriverCreate`/`buildDriverPatch` (solo lo cambiado + `rowVersion`; `clearZone`, `clearMaxStopsPerRoute`, `clearUser`; el usuario solo con `admin.users`), `driverState` (eliminado > inactivo > no disponible > disponible), `linkableUsers`, `documentSchema` + `buildLicenseRequest`/`buildCertificationRequest` (`clearIssuedDate`/`clearExpiryDate`), `rateIssue`/`rateSchema` (tarifa ≥ 0 con 4 decimales; vigencia nunca anterior a HOY de la compañía: `tenantToday()`), `isOpenRow` (solo una fila sin `effectiveTo` se edita o cierra), `previewRequestFor` (ejemplo de 2 intentos: 1 fallido + 1 entregado), `tripSchema`, `canCancelTrip`. Los esquemas piden sus mensajes con `t(clave)` para que la prueba vea el texto EXACTO del manual 04.
- Reglas que se repiten: tarifas efectivo-fechadas = editar abre una versión desde una fecha (por omisión hoy) y «Cerrar tarifa» cierra sin borrar; «sin tarifa» (nivel sin fila) ≠ $0; un chofer eliminado (`isTerminal`/`readOnly`) solo se consulta; sin `driverpay.view` no se pinta ni se pide nada de tarifas, viajes o fórmula; un switch que guarda al instante muestra lo pedido mientras viaja la petición (el clic no parece ignorado).
- Kit nuevo en este lote: `ExpiryChip` (arriba), `ContactPointsPanel.readOnly`, `CommentDialog` (diálogo de confirmación con comentario opcional ≤ 500, errores del servidor dentro, en `features/drivers`) y `useDrivers` movido a `features/drivers/api.ts`.

## Flota (`src/features/fleet`, Lote F-D2)
Catálogo → Flota y mantenimiento (`/catalog/fleet`, `fleet.view`, módulo `CATALOG`). Decisiones: `docs/frontend/loteFD2-decisiones.md`; manual: `docs/manual/frontend/fd2-flota.md`. Pantalla con tarjetas resumen y `Tabs` en `?tab=` (`vehicles` = sin parámetro, `maintenance`, `workOrders`, `fuel`, `expiring`, `zones`, `availability`; F-D3 agregó las tres primeras y las tarjetas «Mantenimiento preventivo (vencidos)» y «Órdenes de trabajo (abiertas)»).
- `FleetScreen` (cabecera «Nuevo vehículo», tarjetas, pestañas), `VehiclesTab` (`SplitPane` lista + ficha; selección en `?vehicle=`; filtros Tipo/Propiedad/Combustible/Estatus al servidor), `VehicleDetailPanel` (`VehicleProfilePanel`: un solo «Guardar cambios» con PATCH mínimo + `rowVersion`, **tres cosas distintas**: casilla Activo, Disponibilidad Disponible/En mantenimiento y «Dar de baja definitiva» = `POST /status` INACTIVE con `CommentDialog`; `VehicleDocumentsPanel` con `ExpiryChip`; campos personalizados y contactos `VEHICLE`; historial `VehicleStatus`), `VehicleCreateModal` + `VehicleFields`, `ExpiringDocumentsTab`, `DispatchZonesTab`, `AvailabilityTab`.
- `api.ts`: `useVehicleList/useVehicle`, `useCreateVehicle/useUpdateVehicle/useVehicleStatusChange/useSetVehicleActive`, `useVehicleDocumentMutations`, `useExpiringDocuments`, `useFleetAvailability`, `useZoneMutations` (la lista de zonas es `useDispatchZones` de `features/drivers`). Toda escritura invalida `fleetKeys.vehicles/expiring/availability`.
- `fleetRules.ts` (puro): `vehicleSchema` (mensajes exactos del manual 04; un número guardado no se puede vaciar porque el PATCH lee `null` como «no cambiar»), `buildVehicleCreate/buildVehiclePatch`, `decimalIssue`, `documentSchema/buildDocumentRequest` (`clearIssuedDate/clearExpiryDate`), `zoneSchema`, `buildExpiringQuery`, `parseWithinDays`, `daysChipInfo`, `issueText` (motivos de disponibilidad en texto claro leyendo el mensaje del servidor; si no calza, el mensaje tal cual), `vehicleState`. Los parámetros numéricos que son años se pasan como texto a `t()` (los números llevan separador de miles).
- Kit nuevo en este lote: `IconTruck` (`kernel/ui/screenIcons`); `Form` quita el aviso de arriba (error sin campo del servidor) cuando el usuario edita un campo (evento `change`; un `reset` por recarga tras un 409 lo deja a la vista).
- Servidor: un vehículo dado de baja definitiva (terminal) responde 409 «El vehículo está dado de baja definitiva; solo se consulta su historial.» a PATCH y a alta/edición/baja de documentos (antes seguía editable).

### Mantenimiento y combustible (Lote F-D3)
Decisiones: `docs/frontend/loteFD3-decisiones.md`; manual: `docs/manual/frontend/fd3-mantenimiento-combustible.md`. Escribir exige `fleet.maintenance`; leer, `fleet.view`.
- `MaintenanceTab` (panel de vencimiento desde `GET /maintenance-schedules/due` con filtros Estado/Vehículo + panel de PROGRAMAS: `ScheduleModal`, desactivar con `ConfirmDialog`, reactivar), `WorkOrdersTab` (lista + ficha arriba en `?workOrder=<publicId>`), `WorkOrderCreateModal` (también lo abre el renglón del panel de vencimiento con vehículo y programa), `WorkOrderDetailPanel` (encabezado con un solo «Guardar cambios», tareas, historial; acciones Iniciar = `ConfirmDialog`, Cerrar orden = `CloseOrderModal` en `WorkOrderDialogs.tsx`, Cancelar = `CommentDialog`), `FuelTab` + `FuelLogModal`. `vehicleChoices.ts` (`useVehicleChoices`: opciones «código · placa» y placa por publicId; las tablas del API solo traen el código) y `maintenanceShared.tsx` (`VehicleCell`).
- `maintenanceApi.ts`: `useSchedules`, `useDue`, `useWorkOrderList` (el API de órdenes devuelve un ARREGLO sin total: `readAllWorkOrders` lo lee completo de a 200 con `fetchAllPages` y la tabla ordena y pagina en pantalla, así ordenar vale para todo lo filtrado), `useWorkOrder`, `useCreateWorkOrder/useUpdateWorkOrder/useWorkOrderStatusChange/useTaskMutations`, `useFuelLogs` (servidor, con `total` y `summary`) + `readAllFuelLogs` (para `DataTable.exportRows`, que también ordena todo lo filtrado), `useFuelMutations`. Cambiar el estatus de una orden o cargar combustible invalida vehículos, fichas, disponibilidad, vencimientos e historiales.
- `maintenanceRules.ts` (puro): `scheduleSchema/buildScheduleCreate/buildSchedulePatch` (`clearIntervalKm/Days`; el último servicio guardado no se vacía), `dueChipInfo/dueNextText/dueRemainingText`, `workOrderCreateSchema/buildWorkOrderCreate`, `schedulesForVehicle`, `workOrderEditSchema/buildWorkOrderPatch` (con tareas los costos no se mandan), `workOrderActions` (OPEN: iniciar/cerrar/cancelar; IN_PROGRESS: cerrar/cancelar; terminal: ninguna), `closeSchema/buildCloseRequest` (odómetro obligatorio con programa por km), `taskSchema/buildTaskRequest`, `fuelSchema/buildFuelCreate/buildFuelPatch` (fecha y hora de la compañía → UTC; `clearOdometer/clearDriver`; el vehículo no se manda), `buildFuelQuery` («hasta» exclusivo = medianoche local del día siguiente). Los mensajes son los del servidor (manual 04 §5–§7).
- Reglas que se repiten: un formulario con `Select` cuyas opciones llegan por red NO pinta sus campos hasta tenerlas (si no, el valor de partida no queda elegido: RHF pone el valor en el `<select>` al registrarlo); una casilla que guarda al instante muestra lo pedido mientras viaja la petición; la fecha y la hora de una carga son dos campos (`DateInput` + `TextInput type="time"`), sin componente nuevo en el kit.
- Servidor (F-D3): `WorkOrderListItemDto` ahora trae `laborCost` y `partsCost`; crear una orden sin vehículo responde 400 «El vehículo de la orden de trabajo es obligatorio.» (antes 404). Se regeneraron `openapi.json` y los dos `schema.d.ts`.

## Escaneo (`src/features/scan`, Lote F-E1)
Operación → Estación de escaneo (`/ops/scan`, `trips.scan`, LTL_GROUND). Decisiones: `docs/frontend/loteFE1-decisiones.md`; manual: `docs/manual/frontend/fe1-escaneo.md`. Patrón de referencia para una pantalla de captura con lector (entrada con foco, Enter, resultado grande con `aria-live`) sin cámara.
- `ScanScreen` (entrada en `<form>`: Enter o «Registrar»; las lecturas van en FILA, una a la vez, para que los resultados salgan en orden; el foco vuelve a la entrada salvo que el usuario esté en otro campo o con un diálogo), `ScanResultBox` (`outcome` → tono/chip, `message` EXACTO del servidor, «qué hacer» por `reasonCode`), `ScanPanels` (`ScanFeedPanel` y `ScanPendingPanel`), `ScanOrderModal` (ficha con `orders.view`; sin él, lo que ya se sabía y sin «Abrir»).
- `scanApi.ts`: `useOutboundScan` (`Idempotency-Key` por intento; si asigna, invalida pendientes, órdenes y rutas), `useUnassignedOrders(query, enabled)`, `fetchOrderKnown`. `useDispatchZones(includeInactive, enabled)` ganó `enabled` (el filtro Zona exige `fleet.view` + CATALOG).
- `scanRules.ts` (puro): `codeProblemKey` (espejo de `NormalizeCode`), `outcomeInfo`, `hintKey`, `voiceKind`, `meterOf`, `assignedOrderIds`, `entryMatchesFilters` (un código sin orden se ve siempre), `buildPendingQuery`. `scanVoice.ts`: `speakWord` (cancela la anterior), `useScanVoice` (localStorage `teikem.scan.voice` con try/catch; sin soporte, deshabilitada). `scanSession.ts`: la lista de la sesión en memoria por usuario y compañía (sobrevive a navegar dentro de la app; se pierde al recargar).
- Kit nuevo: `IconScan`, `IconVolume`, `IconVolumeOff` (`kernel/ui/screenIcons`, prueba en `icons.test.tsx`).

## Despacho (`src/features/dispatch`, Lote F-E2a)
Operación → Sala de despacho (`/ops/dispatch`, `trips.dispatch`, LTL_GROUND). Decisiones: `docs/frontend/loteFE2a-decisiones.md`; manual: `docs/manual/frontend/fe2a-despacho.md`. Patrón de referencia para una pantalla de tres paneles (`SplitPane` anidado) con muchas acciones, cada una con su permiso Y el estatus que el servidor permite. El plano de la ruta, el arrastre y el pin manual son de F-E2b (abajo); el monitoreo, de F-E3.
- `DispatchScreen` (selección en `?trip=`, fecha en `?date=`), `UnassignedPanel`, `ActiveRoutePanel` (+ `RouteStopsList`, `TripIssues`), `DispatchSidePanels` (`DriversPanel`, `TodayRoutesPanel`), `TripCreateModal`, `PlanDayModal`, `ReassignZoneModal`, `DispatchModal`.
- `dispatchApi.ts`: `useTrips(date)`, `useTrip(id)`, `useDispatchable(date)`, `useTripProgress(date)` (monitor, solo para las barras), `useAvailability(date)` y las escrituras (`useCreateTrip`, `usePatchTrip`, `useCancelTrip`, `useAddOrders`, `useRemoveOrder`, `useSetSequence`, `useOptimizeTrip`, `useDispatchBatch`, `useStartTrip`, `useCompleteTrip`, `usePlanDay`, `useReassignZone`); cada intento lleva su `Idempotency-Key` y `invalidateDispatch` deja al día todo (también tras un error). `fleetChoices.ts`: `useFleetChoices(date, enabled)` (opciones con «no disponible») y `withCurrent`.
- `dispatchRules.ts` (puro): `tripActionsOf(trip, perms)` (permiso Y `isEditable`/`canEditHeader`/estatus), `moveStop`/`stopIds` (▲ ▼), `sortedIssues`/`isSelectable`/`selectedWithWarnings`/`batchSummary`, `optimizeDelta(runs)` (compara solo con una corrida anterior `OK` y solo las medidas que traen las dos), `orderProblems(errors)` (422 por orden), `planDateIssue`/`planDateRange` (ayer..+60 días), `tripCreateSchema`/`buildTripCreate`, `buildHeaderPatch` (`clearDriver`/`clearVehicle`), `planDaySchema`/`reassignSchema`, `buildUnassignedQuery` (filtros al servidor, `Take` 500), `problemMessage`.
- Reglas que se repiten: una acción de ruta se pinta solo con el permiso Y el estatus del DTO; lo no disponible se puede elegir y el servidor responde con su 409; los resultados de ventana se cierran con «Listo»; sin `fleet.view` se explica en lugar de romper; las listas de rutas y de choferes no se paginan (el API devuelve arreglos).
- Kit nuevo en este lote: `SearchMultiSelectInput` (`kernel/ui`; `SearchMultiSelect` dentro de un `<Field name>`, valor `string[]`, prueba en `SearchMultiSelectInput.test.tsx`). Cliente: `normalizeField` ya no mutila claves de error que no son campos (`OT-0001`, `NO_DRIVER`).

### Plano de ruta, arrastrar y pin manual (Lote F-E2b)
Decisiones: `docs/frontend/loteFE2b-decisiones.md`; manual: sección «El plano de la ruta» de `docs/manual/frontend/fe2a-despacho.md`.
- `ActiveRoutePanel`: el plano (`RouteMap`) va arriba, como en la maqueta; `RouteStopsList` ahora recibe las paradas YA ordenadas (`shownStops`: el orden pedido mientras viaja la petición, `PendingOrder` válido solo mientras `rowVersion` no cambie; si el servidor niega, `setPending(null)` + el texto exacto) y trae asa de arrastre, elegir parada (`selectedId`/`onSelect`, sincronizado con el plano), pin (`canPin`/`onPin`) y ▲ ▼. `PinModal` (latitud y longitud con los textos del servidor; si hay otras paradas con punto, un `RouteMap` de referencia con `onPick`). `TripIssues` ofrece «Poner pin manual» en el aviso `APPROXIMATE_PINS` (`onApproximate`).
- Reordenar arrastrando = Pointer Events propios sobre el asa (`setPointerCapture`, `touch-action:none`; ratón, lápiz y dedo; ↑ ↓ en el asa y ▲ ▼ siguen). Puro en `dispatchRules.ts`: `reorderIds(ids, from, to)`, `rowIndexAt(bottoms, y)`. El pin manual: `parseCoordinate` (punto o coma), `pinSchema(t)`, `buildPinRequest`, `coordText`, `pinValuesOf`; `mapStops(stops, t)` traduce paradas del despacho a las del plano; `useSetStopLocation` en `dispatchApi.ts`.
- Reglas que se repiten: un SVG dentro de la app necesita `width/height` por CSS (la regla global `svg{width:16px;height:16px}` gana a los atributos); un relleno de patrón SOLO recibe el puntero sobre sus líneas (el fondo que recibe el clic va aparte, sólido); no reordenar el DOM de los pines al elegir uno (se pierde el foco por teclado); Playwright solo alcanza con el ratón lo visible dentro de la lista con scroll (`scrollIntoViewIfNeeded` antes de arrastrar).

## RouteMap (`src/kernel/ui/RouteMap.tsx`, `routeMapRules.ts`, Lote F-E2b)
Plano de ruta ESQUEMÁTICO en SVG propio: sin librerías, sin teselas, sin llamadas a servidores externos. No conoce el despacho: lo reutiliza F-E3 (Monitoreo). Textos en `routeMap.*` (es/en). Export en `kernel/ui` (`RouteMap`, `fitProjection`, `accuracyOf`, `stateOf`, `isGeoPoint`, tipos).
```tsx
<RouteMap
  label={t('dispatch.map.label', { code })}      // nombre accesible del plano (obligatorio)
  stops={[{ id, seq, label: 'Parada 3 · Consignatario · pueblo', short: 'OT-0003', point: { lat, lng } /* o null */, accuracy: 'exact' | 'approximate' | 'manual', state: 'pending' | 'current' | 'done' | 'failed' }]}
  selectedId={id} onSelect={(id) => …}           // con onSelect los pines (y los chips «Sin ubicación») son botones: clic, Enter, espacio
  live={{ lat, lng, label }}                      // punto vivo opcional (monitoreo): cuenta para el ajuste
  origin={{ lat, lng, label }}                    // almacén/salida: SOLO si el servidor lo da; el plano no lo inventa
  draft={{ lat, lng }} onPick={(p) => …}          // pin en prueba y clic en el plano → posición aproximada (no mueve el ajuste)
  height={300} emptyHint="…" showLegend />
```
- `track` (recorrido real en orden de tiempo: línea fina bajo los pines, cuenta para el ajuste). **Lote 256:** `plainPins` (puntos que no son paradas de una ruta, p. ej. las visitas de un vendedor: el tooltip es solo el `label` y la leyenda no lista precisión ni estado) y `legendExtra` (entradas propias de la leyenda, `<span className="lp">…</span>`, antes del crédito del mapa):
  ```tsx
  <RouteMap label={t('…mapLabel')} stops={visitStops} track={path} plainPins
    legendExtra={<span className="lp"><i className="frt-lg-visit" aria-hidden="true" />{t('…legendVisit')}</span>} />
  ```
- `stops` EN ORDEN de secuencia (la línea une las que tienen punto en ese orden; `seq` es el número del pin). Sin punto o con coordenadas fuera de rango = «Sin ubicación: N» debajo del plano; sin ningún punto (ni vivo ni origen) = mensaje «Ninguna parada tiene coordenadas todavía» + `emptyHint`.
- Mapeo de datos del servidor: `accuracyOf(geocodeAccuracyCode)` (`MANUAL` → manual, `EXACT` → exact, lo demás → approximate) y `stateOf(statusCode)` (`COMPLETED`/`DELIVERED` → done, `FAILED` → failed, `ON_THE_WAY`/`ARRIVED`/`IN_PROGRESS` → current, lo demás pending).
- Dibujo: exacto = círculo sólido; aproximado = círculo punteado con halo; manual = rombo; color por estado (pendiente azul —ámbar si es aproximado—, entregada verde, fallida rojo, en curso azul con aro); selección = aro; pines casi encimados se abren en abanico (`spreadOverlaps`); cuadrícula tenue, norte y escala. Ancho = el del contenedor (se mide con `useElementWidth`; 600 sin layout), alto `height`.
- `routeMapRules.ts` (puro, con prueba): `fitProjection(points, w, h, margin)` (equirectangular ajustada al rectángulo con cos(latitud media), centrada, alcance mínimo 0.01°; `project`, `unproject` exacta, `metersPerPx`), `spreadOverlaps`, `niceScale`, `scaleParts`, `accuracyOf`, `stateOf`, `isGeoPoint`.

## Monitoreo (`src/features/monitor`, Lote F-E3)
Operación → Monitoreo de ruta (`/ops/monitor`, `trips.view`, LTL_GROUND). SOLO LECTURA. Decisiones: `docs/frontend/loteFE3-decisiones.md`; manual: `docs/manual/frontend/fe3-monitoreo.md`. Patrón de referencia para una pantalla que sondea al servidor sin vaciarse si falla y que reutiliza `RouteMap` con `live`.
- `MonitorScreen` (fecha en `?date=`, ruta en `?trip=`; título con insignia, río de totales con `.river/.node/.pipe` de `pulse.css` bajo `.pulse`, dos columnas 300 px + resto que se apilan bajo 900 px), `MonitorRoutesList` (buscador al servidor con retardo de 300 ms, zona, «Incluir completadas», tarjetas), `MonitorRoutePanel` (`RouteMap` con `live`, telemetría, último ping, avisos, paradas con `StatusChip domain="RouteStopStatus"`).
- `monitorApi.ts`: `useMonitor(filters)` (`GET /trips/monitor`, `keepPreviousData`, `retry:false`: con un error de red `data` sigue ahí y la pantalla muestra el aviso), `useMonitorTrip(id)` (misma clave que el detalle del despacho), y los hooks de tiempo `usePageVisible`, `useVisibleInterval(run, ms, enabled)` (setInterval propio; sin temporizador con la pestaña oculta, refresca al volver si pasó más de `ms`) y `useNow(ms)` (reloj para «hace N s»). El sondeo NO usa `refetchInterval` de TanStack para poder probarse con temporizadores falsos.
- `monitorRules.ts` (puro): `pingAgeSeconds`, `agoParts/agoText` («hace N s/min/h/d»), `isRecentPing`/`liveSummary` (EN VIVO = algún ping de menos de 120 s), `tripProgress`/`overallProgress` (atendidas = completadas + falladas; el del día sale de los totales del servidor, ponderado), `nextArrival`, `compassOf` (8 vientos), `speedOf`, `pickSelected`, `buildMonitorQuery` (`includeCompleted` siempre explícito), `readFollow/writeFollow` (`teikem.monitor.follow`, con try/catch).
- Reglas que se repiten: los totales del servidor se calculan ANTES de la búsqueda (no recalcular en el cliente); un ping con punto cuenta como punto del plano (con él el plano no está «vacío»); en pruebas con temporizadores falsos usar `vi.useFakeTimers({ shouldAdvanceTime: true })` y `vi.advanceTimersByTimeAsync`; la visibilidad se simula con `visibilityState` + `visibilitychange`.

## Campos personalizados (administración) (`src/features/customfields`, `src/kernel/custom-fields`, Lote F-F1)
`/analytics/custom-fields` (`admin.customfields`, CUSTOM_FIELDS): define los campos que luego pinta `CustomFieldsForm`.
- Hooks (`kernel/custom-fields/api.ts`): `useCustomFieldDefinitionsAdmin(entityType | null, includeInactive)` (`GET /definitions`; `null` = todas las entidades), `useSaveCustomFieldDefinition()` (`mutateAsync({ id?, entityType, body })`: sin `id` = `POST /definitions/{entityType}`, con `id` = `PUT`), `useSetCustomFieldDefinitionActive()` (`{ id, active }`: `DELETE` desactiva, `POST …/restore` reactiva). Cada intento lleva su `Idempotency-Key` y toda escritura invalida todo lo que empieza con `/api/v1/custom-fields` (las fichas ven el cambio al instante).
- Reglas puras (`definitionRules.ts`, con prueba): `FIELD_KEY_PATTERN`/`isValidFieldKey`/`normalizeFieldKey`, `CUSTOM_FIELD_ENTITY_TYPES` (las entidades con ficha donde llenarlas), `validationFieldsFor(tipo)`, `readValidation`/`buildValidationJson` (controles amigables ⇄ `validationJson`, conserva claves desconocidas), `readDefault`/`buildDefault`, `parseListOptions`/`listCodeOf`/`buildListRequest` («Alto, Medio» → `POST /catalogs/lists`), `legacyOptions`/`hasLegacyOptions` (opciones propias de definiciones hechas por API), `definitionSchema` (zod espejo del servidor), `buildUpsert`, `mapServerErrors` (409 del alta → clave; 409 de la edición → tipo; `labels`/`options`/`validationJson` → su control).
- Pantalla: `CustomFieldsAdminScreen` (panel de entidades `.cf-cols` 250 px + `DataTable`), `CustomFieldDefinitionModal` (`FormModal` + `Form`), `CustomListPicker` («Lista de valores»: `ComboSelectInput` con las listas Scope=Lookup y «Nueva lista…» en línea solo con `admin.catalogs`). Agregar una entidad = agregarla a `CUSTOM_FIELD_ENTITY_TYPES` y su nombre en `customFieldsAdmin.entityNames` (solo si ya tiene un `CustomFieldsForm` y el servidor tiene su resolver).

## Vistas e informes (`src/features/analytics`, Lote F-F2)
`/analytics/reports` (`analytics.view`, ANALYTICS; escribir `analytics.manage`). Decisiones: `docs/frontend/loteFF2-decisiones.md`; manual: `docs/manual/frontend/ff2-vistas.md`. Sin `?view=` es la galería (`ReportGallery`: un panel por fuente de `/data-sources`, acordeón abierto por defecto, 2 por fila; `QBox` por nombre de vista o fuente); con `?view=<id>` es el resultado (`ReportResultScreen`, patrón de Rentas).
- Hooks (`reportsApi.ts`): `useReports()` (todas las vistas visibles; clave `['/api/v1/analytics/reports','all']`), `useRunReport(id, body|null)` (`take` 5000; `null` = rango personalizado incompleto, no consulta), `usePreviewReport(fuente, body|null, take)`, `useSaveReport()` (`{ id|null, source, body }`: POST o PUT), `useDeleteReport()`. Toda escritura invalida el prefijo `/api/v1/analytics/reports` (también la lista y la corrida de Rentas). `useRentalReports`/`useReportRun` de Rentas no cambian.
- Reglas puras (`viewRules.ts`, con prueba): `fieldGroups/fieldIndex/flatFields` (campos propios, `cf.<clave>` y `REL.Campo` de las relaciones cuyo destino el usuario puede leer), `ViewDraft` con `blankDraft/draftFromReport/buildReportBody/previewBody` (columns, groupJson, sortJson, filterJson ⇄ borrador; reenvía `scheduleCron`, `deliveryEmails` y `chartType` porque el PUT los reemplaza; `descriptions: null` = no tocarlas), `withRelation/withGroupBy/withAggregateFn/withFilterRows` (quitar una fuente combinada o la agrupación limpia lo que dependía), `sortChoices/validSort`, `validateDraft`, `nameTaken`, `groupReportsBySource`, `viewSubtitle`, `decorateResult` (rotula agregados «Suma · Piezas» y campos personalizados; un conteo nunca es dinero), `runBody` (rango: «Todo» por omisión; sin campo de fecha en la fuente siempre «Todo»), `aggregateKey` (= `AnalyticsEngine.AggKey`).
- Piezas: `ViewBuilderModal` (alta/edición; errores del servidor con `applyProblemDetails`: título en toast y aviso, campos `name/columns/secondary/filterJson/groupJson/sortJson/shares` bajo su sección, 409 bajo el nombre), `FilterRowEditor` (fila campo · operador · valor compartida con `DefinitionEditor`), `ViewBadge` (Por defecto / Creada por X), `ReportResultTable` (ahora con `compact` para la vista previa) y `useReportFormatters`, `filterReportRows` (búsqueda libre sobre lo cargado). Estilos en `reports.css` y `filterRow.css`.
- Reglas que se repiten: editar/eliminar solo con `canManageView` (`!isSystem && canEdit`) dentro de `<Can perm="analytics.manage">`; la exportación es en el cliente con lo cargado (aviso si `total` > lo cargado); no se muestran programación ni correos (no hay proceso que los use).

## Impresoras y labels (`src/features/printing`, `src/features/system/PrintersScreen.tsx`, Lote F-G1)
Sistema → Impresoras y labels (`/system/printers`, `printers.manage`, SYSTEM). Decisiones: `docs/frontend/loteFG1-decisiones.md`; manual: `docs/manual/frontend/fg1-impresoras.md`
(y el capítulo 12 del servidor). Pantalla de la maqueta `printers()`: nota por estación, «Esta computadora» (QZ Tray), dos `StationPrintPanel` (labels y documentos),
`LabelBuilderPanel` (9 elementos, vista previa en vivo, plantillas) y, debajo, «Ajustes de la compañía» («Imprimir labels directo a la impresora») y `PrintersPanel`.
- `printingApi.ts`: `usePrinters`, `useLabelTemplates`, `useStationOptions(enabled)` (`GET /printing/station-options`, `handleAccessDenied: false`; lo leen también quien
  imprime), `usePrintingSettings`/`useSavePrintingSettings`, `usePrinterMutations`, `useTemplateMutations`; toda escritura invalida `printingKeys.all`.
- `stationConfig.ts` (puro + localStorage `teikem.print.station.v1.{tenantId}`): `readStationConfig`/`writeStationConfig`/`parseStationConfig` (dañado = por defecto),
  `resolvePrinter(kind, config, options)` y `resolveTemplate(config, options)` (estación → compañía → integrado, con aviso si lo elegido ya no está activo), `mediaInches`.
- `printActions.ts`: `labelPdfFactory`, `testDocumentPdf`, `printWith(resolved, make, fileName)`, `outcomeMessage(outcome, t)` — **F-G2 imprime los labels de las órdenes
  con esto**. `printerRules.ts` (puro): `printerSchema`, `printerValuesOf`, `buildPrinterRequest`, `initialTemplateId`. `labelTexts.ts`: `useLabelTexts()`.
- **F-G2 (labels y documentos)**: `orderLabels.ts` (puro): `labelOrderFromList`/`labelOrderFromDetail`, `orderLabelsOf` (uno por PIEZA con el número de su
  paquete y «i de N»), `buildLabelJob` (`cancelled`, `withoutNumber`, `large` ≥ `LARGE_LABEL_JOB` = 500, sin tope), `cityLine`. `usePrinting()` (`usePrinting.tsx`; funciona sin
  sesión): `printLabels(orders, { afterSave? })`, `printDocument(spec, fileBase)`, `dialog` (vista previa con Imprimir / Descargar PDF cuando la estación tiene «Confirmar antes»;
  renderícelo en la pantalla), `busy`, `labelOnSaveDefault`. Documentos: `features/orders/orderDocuments.ts` (`waybillSummarySpec`, `packingListSpec`) y
  `features/scan/missingReport.ts` (`missingReportSpec`, `zoneGroupOf`); `ReportSpec.paper: 'a4' | 'letter'` (A4 por omisión) en `reportPdf.ts`.
- QZ Tray: la librería oficial se sirve de `web-app/public/vendor/qz-tray.js` (no se descarga de internet; sin ella todo cae al PDF del navegador con aviso).


## PDF con la marca de la compañía (Lote 213, 2026-10-23)
- Todo PDF (tablas de `DataTable`, tablas agrupadas y reportes) toma sus colores de la marca de la compañía con `readPdfBrand()` (`kernel/ui/pdfBrand.ts`): la barra (`--navbar`) para encabezados, títulos y bandas, el acento (`--flow`) para el filete y el tercer color (`--money`). **No se agregan colores fijos nuevos a un PDF**: se pide a `readPdfBrand()`. Sin marca propia (o sin DOM, como en vitest) valen los colores de siempre (`DEFAULT_PDF_BRAND`).
- El logo del encabezado de una tabla es `loadTableHeadingLogo()`: el de la compañía y, si no subió ninguno, el lockup de Teikem. Los reportes dibujan el símbolo de Teikem como respaldo.

## Lote 221 (P1) — Precios y ofertas (`features/warehouse`)
- Pantalla `/money/prices` (Contabilidad → Precios y ofertas, `sales.pricelist`; `PriceListsScreen` envuelve `PriceListsTab`; `?tab=prices` redirige; botón «Nueva oferta» = selector de producto propio → editor del kit): ofertas como tarjetas con foto y listas de precios (`PriceListEditorModal`: datos, clientes escogidos, renglones producto/kit → precio con foto, publicar / borrador / desactivar). Hooks en `priceListApi.ts`; reglas puras (estado, validación, cuerpo, precio) en `priceListRules.ts`.
- ~~Editor del kit: `KitPromoSection` («Es promoción»)~~: **quitado en el lote 229** (las ofertas son aparte, ver abajo). ~~`KitEditorModal`/`KitEditorByIdModal`~~: **borrados en el lote 231** (con `KitTab` y `kitRules.ts`; el editor de piezas reutilizable es `KitPiecesEditor`, ver «Lote 231»). `StoredImage` pinta una foto del almacén con la sesión (`useStoredFileUrl`). La lista de precios viene completa del servidor (sin paginar): no lleva `exportRows`.

## Lote 229 — Ofertas aparte, kit de oferta y foto del producto (`features/warehouse`, `features/sales/wizard`)
- **Precios y ofertas** (`PriceListsTab`): dos secciones, **Ofertas** (`OffersPanel`, `GET /api/v1/offers`) y **Listas de precios**. «Nueva oferta» y cada tarjeta abren `OfferEditorModal`; el flujo viejo (kit con «Es promoción», `/price-lists/offers`, `/products/{id}/promo`) ya no se llama desde la web.
- Hooks en `offerApi.ts`: `useOfferList(query)`, `useOffer(publicId)`, `useOfferActions()` → `{ create, update, publish, unpublish, deactivate, reactivate, uploadImage, removeImage, addItems, setItemPrice, removeItem, uploadItemImage, removeItemImage, addClients, removeClient, createKit, updateKit }` (dejan la `OfferDto` devuelta en la caché del detalle); `useProductImage(publicId)` / `useProductImageActions(publicId)` → `{ upload(file), remove() }` (invalidan listas, ofertas y catálogo del pedido). Puras en `offerRules.ts`: `offerDraftError`, `toOfferRequest` (sin «hasta» → `clearValidTo`), `offerPublishBlocker`, `offerStateKey`/`offerStateTone`, `offerIsOpenEnded`, kit de oferta (`OfferKitDraft`, `offerKitDraftError`, `toOfferKitRequest`, `toOfferKitUpdate`, `offerKitSavings` = suma de las piezas a su precio de venta y ahorro, `piecesFromKit`), `isProductPhoto`/`PRODUCT_PHOTO_ACCEPT`.

| Componente | Props | Uso |
|---|---|---|
| `OffersPanel` | `includeInactive`, `onOpen(publicId)` | tarjetas de ofertas (foto, nombre, estado, vigencia con «Sin fecha de fin: vale hasta que la desactive» en `.of-open`, a quién aplica, renglones). `<OffersPanel includeInactive={false} onOpen={setOfferId} />` |
| `OfferValidity` | `offer` (`validFrom`, `validTo`, `hasEndDate`) | «Del … al …» o «Desde el …» + el aviso de sin fecha de fin. `<OfferValidity offer={o} />` |
| `OfferEditorModal` | `publicId` (null = nueva), `onClose` | editor completo (datos, foto, clientes, renglones con las dos maneras de agregar, foto por renglón, publicar/borrador/desactivar/reactivar, `warnings` como avisos). Lectura con `sales.view`, edición con `sales.pricelist`. `{id !== undefined && <OfferEditorModal key={id ?? 'new'} publicId={id} onClose={() => setId(undefined)} />}` |
| `OfferWarnings` | `warnings` (`OfferWarningDto[]`) | recuadro `role="status"` con los avisos del servidor (no es error). `<OfferWarnings warnings={offer.warnings} />` |
| `OfferKitModal` | (cambiado en el lote 231: ver «Lote 231») | |
| `ProductPhotoBlock` | `publicId` (null = producto nuevo: solo avisa), `titleId?` | bloque «Foto» (`section.pe-block`) del editor de producto: vista previa, subir/cambiar/quitar con `inventory.manage` (JPG/PNG/WEBP; mensajes del servidor tal cual); sin foto propia muestra la efectiva (primera pieza del kit). Botones `type="button"`: va dentro del `<Form>` del editor sin enviarlo. `<ProductPhotoBlock publicId={product?.publicId ?? null} />` |

- **Pedido guiado**: `wizard/priceSource.ts` (puras: `catalogItemOf`, `itemNotices`, `priceSourceOf(productId, catálogo, guardado)` → `{ fromOffer, offerName, notices }` con `linePrices` mandando sobre el catálogo, `cartPriceNotices`) y `wizard/PriceNotices.tsx`: `PriceNoticeList({ notices, label })` (avisos discretos junto al precio), `CartLinePriceInfo({ productPublicId, sku, clientPublicId, saved })` (chip «Oferta «nombre»» + avisos en la línea del carrito), `DeliveryPriceNotices({ cart, clientPublicId, saved })` (recuadro en el paso de entrega). Las tarjetas de oferta muestran `offerName` y «Válida hasta …» / «Sin fecha de fin»; un precio `priceSource = OFFER` lleva el chip «Oferta»; un `isOfferKit` solo sale como tarjeta.
  `<CartLinePriceInfo productPublicId={l.productPublicId} sku={l.sku} clientPublicId={state.clientPublicId} saved={saved} />`
- Estilos propios en `features/warehouse/offers.css` (`.of-*`, `.pp-*`) y `wizard/priceNotices.css` (`.wz-notices`, `.wz-price-notices`), solo con variables del tema.

## Lote 223 (P3) — Pedido guiado web (`features/sales/wizard`)
- Ruta `/sales-orders/new-order` (`NewOrderScreen`, `sales.create`, módulo `SALES_ORDERS`, sin ítem de menú): botón «Nuevo pedido» de Órdenes de venta, junto a «Nueva orden». Cuatro pasos con barra de progreso (`ClientStep`, `ProductsStep` + `CartBar`, `DeliveryStep`, `AuthorizationStep`); «Siguiente» guarda el borrador con `step` (POST la primera vez, PATCH después) y deja `?order=<publicId>` en la dirección: abrir esa dirección retoma el borrador en el primer paso pendiente (`resumeStep`).
- Reglas puras (carrito, validación por paso, cuerpo de cada paso, resumen del servidor con el porqué del envío, qué pasó al enviar, alta mínima del cliente nuevo) en `wizardRules.ts`, sin React: la app móvil (P4) las puede copiar. Hooks en `wizardApi.ts` (catálogo por marca, buscador de clientes, borrador, firma, `/submit`, `/clients/basic` y sus fotos).
- `AvailabilityDialog` de `OrderModal.tsx` está exportado y acepta `onRequest(allowBackorder, overrideCredit)` para solicitar por otro camino (el pedido guiado repite `/submit` tras un 409 de inventario o un 422 de crédito).
- Pruebas: `wizardTestApi.ts` (fetch simulado + `recordingFormData` para los multipart) y `wizardTestKit.tsx` (`WizardProviders`, `StepHarness`) son solo para las pruebas del pedido guiado.

## Lote 225 (P5) — QuickBooks (`features/sales`, `features/system/settings`)
- Órdenes de venta guarda la pestaña en `?tab=` (`orders` = sin parámetro, `backorders`, `returns`, `quickbooks`; desconocida o sin permiso = Órdenes): el Pulso y «Necesita tu atención» abren `/sales-orders?tab=quickbooks`. La pestaña **QuickBooks** (`QuickBooksTab`) se pinta con cualquiera de `sales.quickbooks.view|mark|export` (como el API); `&qb=history` abre «Ver las ya pasadas».
- Hooks en `quickBooksApi.ts`: `useQuickBooksPending()` (lista completa, sin paginar: no lleva `exportRows`), `useQuickBooksHistory(query)` + `quickBooksHistoryPage(filtros)` (paginado por el servidor: `exportRows={() => fetchAllPages(quickBooksHistoryPage(filtros))}`), `useQuickBooksMutations()` → `{ exportFile(includeNew), confirm(ids), mark(ids | 'all'), unmark(ids) }` (parten en tandas de 1000 e invalidan la lista y la cifra del Pulso), `useQuickBooksSettings()` / `useSaveQuickBooksSettings()`.
- Puras en `quickBooksRules.ts`: `markBatches`, `base64ToBytes` / `downloadBase64File(b64, nombre, tipo)` (baja un archivo del API en base64 con sus bytes exactos: el IIF va en Windows-1252), `filterPending`, `newDataOf` («ver datos» de una factura), `quickBooksDraftOf` / `quickBooksDraftError` / `quickBooksSettingsRequest` (PATCH con solo lo que cambió; `''` = valor por omisión; término `''` = se quita).
  `downloadBase64File(dto.contentBase64 ?? '', dto.fileName ?? 'archivo.iif', dto.contentType)`
- Ajustes → Operación → QuickBooks: `<SettingsQuickBooksSection canEdit />` (con el módulo SALES_ORDERS y `sales.quickbooks.view` o `admin.tenant`).

## Filtros de Órdenes de venta (`features/sales`, 2026-11-09)
- Pestaña Órdenes: `Filters` (con Limpiar) en este orden: `QBox` → «Fecha» (`SelectFilter`: Solicitada por omisión / Requerida, dentro de `<FilterScope off>`) + `DateRangeFilter` (etiqueta = la fecha elegida; `mode` `past` para la solicitada, `both` para la requerida) → `ClientSearchSelect` → `ProductSearchSelect` → `SearchSelect` de estatus (`ORDER_STATUSES`) → `ToggleFilter` «Solo los asignados a mí». El estado (`OrdersFilterState`) vive en `SalesOrdersScreen` (sobrevive al cambio de pestaña); cambiar un filtro vuelve a la página 1.
- Puras en `ordersFilters.ts`: `EMPTY_ORDERS_FILTERS`, `hasOrdersFilters(f)`, `ordersApiFilters(f, búsquedaPausada)` → `SalesOrderFilters`. En `salesApi.ts`: `salesOrderListQuery(filtros)` (listas repetibles `status`, `clientPublicId`, `productPublicId`; `dateField=REQUIRED` solo con rango), `useSalesOrders(filtros, skip, take)` y `salesOrderPageReader(filtros)` para `exportRows` (Exportar y el orden leen TODO lo filtrado).
  `exportRows={() => fetchAllPages(salesOrderPageReader(ordersApiFilters(filters, search)))}`

## Lote 230 — Medidas y peso del producto, «No sustituible» y sustitución de piezas al pedir (`features/warehouse`, `features/sales`)
- `productMeasures.ts` (puro, espejo de `ProductDimensionRules`; mismos vectores que `ProductDimensionRulesTests`): `DIMENSION_UNITS`, `WEIGHT_UNITS`,
  `volumeM3Of(l, w, h, unidad)` (m³, 4 decimales, mitad lejos de cero), `volumeInUnit`, `cubicUnit`, `toCubicMeters`/`fromCubicMeters`, `toKg`/`fromKg`,
  `roundAway`, `measuresDefaults(detalle, sugerencia)` (unidad del producto o la sugerida; volumen guardado en la unidad cúbica del formulario; peso
  viejo sin unidad = KG), `volumeView(v)` → `{ calculated, volume, unit, m3 }`, `measuresCreateBody(v)`, `measuresPatchBody(v, dirtyFields)`, esquemas
  `dimensionSchema(t, 'length'|'width'|'height')`, `weightSchema`, `manualVolumeSchema` y `measuresIssues(v, t)` (topes que dependen de la unidad), con
  los mensajes exactos del servidor (`warehouse.products.errors.*`).
  `const v = volumeView({ length: 10, width: 10, height: 10, dimensionUnit: 'IN', volume: null })   // { calculated: true, volume: 1000, unit: 'IN3', m3: 0.0164 }`
- `useUnitsSuggestion(options?)` (`features/warehouse/api.ts`): `GET /products/units-suggestion` (`inventory.view`), caché 10 min, sin redirigir en 403;
  sin respuesta valen las de Puerto Rico (`FALLBACK_SUGGESTION` = IN / LB).
- ~~Editor del kit (`KitEditorModal`)~~ (borrado en el lote 231): la casilla «No sustituible» por pieza vive ahora en `KitPiecesEditor`
  (`KitPiece.notSubstitutable`, desmarcada = sustituible; viaja en `components[].notSubstitutable`).
- Sustitución al pedir: `useKitSubstitutes(kitPublicId, enabled)` (`features/sales/salesApi.ts`, `GET /sales-orders/kits/{id}/substitutes`, `sales.create`)
  y las reglas puras de `kitSubstitution.ts`: `substituteOptions(subs, piezas, pieza)` (los válidos, sin el puesto ni los que ya son otra pieza),
  `substitutePiece(piezas, original, sustituto)`, `undoSubstitution(piezas, original)`, `piecesToRequest(piezas)` (todas; la sustituta con
  `substitutesProductPublicId`), `originalOf`, `catalogPieceOf`, `substituteLabel` («SKU · Nombre · Marca»). `KitPiece` gana
  `substitutesProductPublicId`/`substitutesSku`/`substitutesName`.
- `KitLineBlock` (borrador de `OrderModal` y carrito del pedido guiado): con `sales.create` las piezas salen del endpoint de sustitutos (también sin
  `inventory.view`); «Cambiar» (`aria-label` «Cambiar {SKU}», `aria-expanded`) solo en piezas con sustitutos y no marcadas; la lista muestra solo los
  válidos; escoger deja «en lugar de {SKU}» y «Deshacer». El precio de la línea no cambia. `KitComponentsSection` (orden guardada) muestra la pieza real
  con «en lugar de …».
  `<KitLineBlock line={l} saved={savedLine} onPieces={(components) => setLine(l.key, { components })} />`

## Lote 231 — Kit de oferta con biblioteca (`features/warehouse`, `features/sales`)
- El kit de oferta vive en la **biblioteca de kits de oferta** (`/api/v1/offers/kits`) y una oferta lo usa con un renglón y su precio; su composición no
  cambia una vez usado (`compositionLocked`). En Productos ya no hay pestaña «Kit» ni «Convertir en kit» (`ProductDetailScreen` solo Lotes y Series;
  `?tab=kit` abre Lotes); `KitTab`, `KitEditorModal`, `kitRules.ts` y `useSetKit` se borraron. La lista de productos ya no trae kits de oferta (servidor).
- Hooks nuevos en `offerApi.ts`: `useOfferKitLibrary({ q?, includeInactive? }, enabled?)` (`OfferKitLibraryItemDto[]`, conserva lo anterior mientras
  busca), `useOfferKitLibraryItem(productPublicId)`; `useOfferActions().updateKit` ahora es `PATCH /offers/kits/{id}` con `{ productPublicId, body }`.
  Todo cambio de una oferta o de un kit vuelve a pedir la biblioteca (`offerKeys.library`).
- Puras: `kitPieces.ts` (comunes a todo editor de piezas) `KitPiece`, `newKitPiece`, `pieceQuantity`, `kitPiecesError` → `noPieces` \| `pieceProduct` \|
  `pieceQuantity` \| `pieceRepeated` (textos en `warehouse.products.kit.err.*`), `piecesToComponents`, `piecesFromComponents`; `offerRules.ts` suma
  `offerKitDraftError(d, editing?, locked?)`, `toOfferKitUpdate(d, locked?)` (bloqueado = solo `name`), `isPiecesProblem`, `suggestedKitPrice(kit)`
  (último precio como texto), `libraryKitItem(kit, precio)` (renglón o null si falta el precio), `kitInOffer(items, kitId)`; `OfferKitDraft.adjustable?`.
- `ProductPicker` gana `includeOfferKits?` (solo lo manda la línea de `OrderModal`, la orden de venta clásica). `substituteOptions` devuelve `[]` si
  `subs.isOfferKit === false` (solo el kit de oferta cambia piezas).

| Componente | Props | Uso |
|---|---|---|
| `KitPiecesEditor` (`features/warehouse/KitPiecesEditor.tsx`) | `pieces: KitPiece[]`, `onChange?` (sin él = solo lectura), `readOnly?`, `idPrefix`, `ownOnly?`, `ownerClientPublicId?`, `legend?` («Piezas del kit»), `showHelp?` (ayuda de «No sustituible», por omisión sí) | piezas de un kit: por renglón buscador de producto («Pieza N»), «Cantidad», casilla «No sustituible» («Pieza N: no sustituible») y quitar; «Agregar pieza». En solo lectura, lista `region` «Piezas del kit» con SKU, nombre, × cantidad y chip «No sustituible». A 360 px el producto ocupa el renglón y lo demás baja (`kitPieces.css`). `const [pieces, setPieces] = useState([newKitPiece('p0')])` → `<KitPiecesEditor pieces={pieces} onChange={setPieces} idPrefix="kit" ownOnly />` → `piecesToComponents(pieces)` |
| `OfferKitModal` | `offerId`, `offerName`, `mode: 'pick' \| 'new' \| 'edit'`, `item?` (renglón a cambiar en `edit`), `offerItems?` (para no repetir un kit), `onClose` | `pick`/`new` con pestañas «Usar un kit anterior» (buscador de la biblioteca por SKU o nombre; cada kit con piezas, última oferta y último precio; al escoger: composición en solo lectura con la nota «La composición de un kit anterior no se cambia…», precio editable prellenado con el último, «Agregar a la oferta» = `POST /offers/{id}/items`, «Crear un kit nuevo con estas piezas») y «Crear un kit nuevo» (SKU, nombre, precio, `KitPiecesEditor`, «Ajustable al pedir», suma y ahorro; `POST /offers/{id}/kits`). `edit`: nombre siempre, piezas solo si `compositionLocked` es false (`PATCH /offers/kits/{id}`). Mensajes del servidor tal cual. `<OfferKitModal offerId={id} offerName={name} mode="pick" offerItems={offer.items} onClose={close} />` |

## Lote 232 — Kit ARMADO: producto con inventario; armar y desarmar (`features/warehouse`)
- **Alta** (`ProductEditorModal`): arriba la pregunta «¿Lo que va a crear es un kit?» (campo `kitChoice` 'no' | 'yes', «No» por omisión). Con «Sí» aparecen ahí mismo
  la composición y «¿Cuántos kits arma ahora?» (solo con `inventory.adjust`: `assembleQuantity`, `assembleWarehousePublicId`, `assembleToBinId`), el rastreo y el costo
  de compra pasan a informativos (los deciden las piezas) y viajan `isAssembledKit: true`, `kitPieces`, `trackingType: null`, `purchaseCost: null` y lo de armar
  (`assembledKitCreateFields`). Un producto normal no manda nada de esto. **Edición** de un kit armado (`product.isAssembledKit`): composición editable mientras
  `compositionLocked` sea falso (al guardar va un `PUT …/assembled-kit` antes del PATCH; si no, solo lectura con «La composición ya no se cambia: cree un kit
  nuevo»), rastreo y dueño fijos, existencia de kits, «se pueden armar» por almacén y el enlace «Armar y desarmar» (`?tab=assemblies` de la ficha).
- **Ficha** (`ProductDetailScreen`): distintivo «Kit armado» y pestaña «Armados» (`KitAssembliesPanel`). **Lista**: distintivo «Kit armado» en la fila (el servidor
  no ofrece filtro). En el pedido guiado y la orden el kit armado llega con `isKit=false`: se vende como un producto normal (sin piezas ni «Cambiar»).
- Hooks en `assembledKitApi.ts`: `useAssembledKit(publicId)`, `useKitAssemblies(publicId, { skip, take })` + `kitAssembliesPage(publicId)` (para `exportRows`),
  `useSetKitComposition()`, `useAssembleKit()`, `useDisassembleKit()` (armar/desarmar invalidan el kit, su historial y toda la existencia con
  `invalidateAssembledKit`), `usePiecesExitOptions(warehouse, ids)` (opciones de salida de varias piezas, rank 1 = la sugerida por la rotación).
- Puras en `assembledKitRules.ts` (espejo de `AssembledKitRules`; vectores de `AssembledKitTests` en `assembledKitRules.test.ts`): `kitsCoveredBy`,
  `canAssembleInOne` / `canAssembleTotal` (un lote por pieza / juntando lotes), `decideTracking`, `kitExpiry`, `kitQuantityProblem` (entera, 1 a 100,000),
  `splitReturn`, `assembledPiecesProblem(piezas, fichas, dueño)` (sin kits como pieza, sin serie, activas, mismo dueño, máx. 50), `assembledPiecesInput`,
  `piecesSignature`, `piecesFromAssembled`, `pieceStocksFromExitOptions`, `assembleRequest`, `assembleSummary`, `disassembleReturns`, `disassembleRequest`,
  `problemMessages`, `choiceKey`/`parseChoiceKey`, `KIT_EXCLUDED_ZONE_TYPES` (cuarentena, cross-dock, renta).
- `KitPiecesEditor` gana `substitutable?: boolean` (false = sin «No sustituible» ni su ayuda; lo usa el kit armado).

| Componente | Props | Uso |
|---|---|---|
| `KitQuestion` (`AssembledKitEditor.tsx`) | `idPrefix` | radios «No» / «Sí, es un kit» sobre el campo `kitChoice` del `Form` que lo contiene. `{!isEdit && <KitQuestion idPrefix={formId} />}` |
| `NewKitBlock` | `idPrefix`, `pieces`, `setPieces`, `infos` (de `usePieceInfos`), `problem`, `canAdjust` | composición del alta + «¿Cuántos kits arma ahora?» con «se pueden armar N» (lo disponible de las piezas en el almacén). `<NewKitBlock idPrefix={id} pieces={p} setPieces={setP} infos={infos} problem={msg} canAdjust />` |
| `EditKitBlock` + `useEditKitComposition(publicId, esKit)` | `idPrefix`, `publicId`, `editable`, `composition`, `problem`, `onNavigate` | composición en edición (bloqueada = solo lectura), existencia y acceso a armar. `const c = useEditKitComposition(id, true)` → `<EditKitBlock … composition={c} />`; al guardar `if (c.changed && !c.locked) PUT` |
| `KitInfoField` | `id`, `label`, `value`, `className?` | campo informativo de solo lectura. `<KitInfoField id={x} label={t('…trackingInfo')} value={t('…trackingLot')} />` |
| `usePieceInfos(pieces)` / `usePiecesProblemText()` / `trackingOfPieces(pieces, infos)` | | fichas de las piezas escogidas (rastreo, kit, dueño, activa); texto del problema; rastreo que resulta (null = aún no se sabe) |
| `AssembleKitModal` | `open`, `publicId`, `sku`, `defaultWarehousePublicId?`, `defaultBinId?`, `onClose` | «Armar kits»: cantidad, almacén, posición destino, de dónde sale cada pieza (sugerida o escogida), notas → «Revisar» → resumen (piezas que salen, kits que entran, nota del costo) → «Armar N kit(s)». Errores del servidor tal cual arriba. `<AssembleKitModal open={o} publicId={id} sku={sku} onClose={close} />` |
| `DisassembleKitModal` | `publicId`, `assembly` (`KitAssemblyDto` \| null = cerrado), `onClose` | «Desarmar» un armado: cantidad (por omisión lo que queda; parcial), almacén de los kits, posición de regreso (vacía = de donde salió), resumen de lo que vuelve a cada lote. `<DisassembleKitModal publicId={id} assembly={a} onClose={() => setA(null)} />` |
| `KitAssembliesPanel` | `publicId`, `sku`, `defaultWarehousePublicId?`, `defaultBinId?` | pestaña «Armados»: explicación, existencia, «se pueden armar», «Armar kits» (`inventory.adjust`) e historial paginado por el servidor (con `exportRows`) con «Desarmar» por fila. `<KitAssembliesPanel publicId={id} sku={p.sku} />` |
- Estilos en `features/warehouse/assembledKit.css` (`.ak-*`), solo variables del tema; a 360 px las rejillas pasan a una columna y las tablas de resumen parten el texto.

## Lote 241 — Análisis de ventas (`features/salesAnalysis`)
`/analytics/sales` (`sales.analysis.view|sales.analysis.manage` + `SALES_ORDERS`), pestañas en `?tab=` (`movement`, `charts`, `setup`; la sección de Configuración en `?sec=`). Hooks en `salesAnalysisApi.ts` (`saKeys`; toda escritura invalida `[SA]`), reglas puras en `salesAnalysisRules.ts`, Excel en `salesAnalysisExcel.ts`. Piezas que se pueden reusar:

| Pieza | Props / firma | Uso |
|---|---|---|
| `ChartFrame` (`SalesCharts.tsx`) | `title`, `subtitle?`, `summary` (resumen textual), `table: { headers, rows }` (tabla alternativa en «Ver los datos»), `height`, `legend?: { label, color, kind?: 'box'\|'mark'\|'line' }[]`, `actions?`, `empty?`, `children` (un gráfico de recharts) | marco accesible de un gráfico: `figure` con título, dibujo `role="img"` con `aria-label` = título + resumen, leyenda HTML (no la de recharts) y los datos en una tabla plegable. `<ChartFrame title={t('…')} summary={s} table={{ headers, rows }} height={260}><BarChart …/></ChartFrame>` |
| `MonthlySalesChart`, `RepQuotaChart`, `LineShareChart`, `TopUnitsChart`, `CoverageChart` | datos ya normalizados (`monthRows`, `repQuotaFrom*`, `lineShareFrom*`, `topUnitsSeries`, `coveragePoints`) + `animate?` (false = sin animación: presentación e impresión) | venta por mes (total / apilada por línea), venta contra cuota (barra con color por cumplimiento + marca de la cuota con `Scatter` en `ComposedChart` vertical), dona de participación, líneas de unidades por mes y cobertura en barras horizontales con umbrales. Colores `SERIES_COLORS` / `COMPLIANCE_COLOR` / `COVERAGE_COLOR` = variables del tema. `<RepQuotaChart points={repQuotaFromRows(byRep.reps ?? [])} month={byRep.month} />` |
| `KpiTiles` (`SaParts.tsx`) | `items: { key, label, value, sub?, tone?: 'up'\|'down'\|'flat'\|'met'\|'near'\|'below'\|'none', extra? }[]`, `label`, `loading?` | tarjetas de cifras (una por renglón a 360 px). `<KpiTiles label={t('…')} items={[{ key: 'sales', label: 'Venta', value: fm.money(v) }]} />` |
| `ComplianceBar`, `CoverageChip`, `AbcChip`, `MovementStatusChip`, `MonthSelect`, `Warnings`, `QueryError` | `value` / `weeks, months?` / `abc` / `status` / `id, label, value, options, onChange, emptyLabel?` / `items` / `error` | semáforo de cuota (≥ 100 % verde, ≥ 90 % ámbar, rojo), semanas de cobertura (rojo < 2, ámbar < 4, verde), chips de ABC y estado, selector de mes 'AAAA-MM' con el nombre en el idioma |
| `useSaFormat()` + `formatPct`, `formatSignedPct`, `formatCompactMoney` (`saFormat.ts`) | null → '—' | moneda, unidades, porcentajes de una fracción (`0.4755` → `47.6%`) y moneda compacta de ejes (`$58.9K`) con los ajustes de la compañía |
| `buildSheet(XLSX, { name, rows, widths, headerRow?, filterLastRow? })`, `buildWorkbook`, `num(v, z)`, `fx(formula, v, z)`, `FMT`, `excelDay`, `col(i)`, `downloadWorkbook(make, fileName)` (`salesAnalysisExcel.ts`) | celdas con tipo, formato de número y fórmula **con su valor calculado** | libro de Excel con varias hojas, anchos, formatos `$#,##0.00` / `0.00%` y fórmulas de totales (SheetJS comunidad: sin estilos, paneles fijos ni gráficos). `buildByRepWorkbook` / `buildMovementWorkbook` arman los dos libros del dueño |
| `ClientSalesRepPanel` | `client: ClientDetail` | «Representante de ventas» en la ficha del cliente; se protege solo (módulo + permiso); con `.manage` lo cambia |
- Estilos en `salesAnalysis.css` (`.sa-*`). `.sa-scroll` = contenedor con desplazamiento propio (matrices, tablas anchas) y **`position: relative`**: sin él, un hijo `position: absolute` (p. ej. un `.sr-only` dentro de una tabla) se escapa del recorte y provoca scroll horizontal de la PÁGINA a 360 px. Una clase de leyenda no puede llamarse `.sw` (es el interruptor de `base.css`).
- Impresión: `@media print` con `body:has(.sa-present)` oculta el shell, Kemi y lo marcado `.sa-noprint`, fuerza el tema claro y no parte los bloques `.sa-block`.

## Lote 247 (Lote C) — Precios especiales y ofertas por cliente y por cadena (`features/specialPrices`, `features/chains`, `features/warehouse`, `features/sales`)
- `SpecialPricesPanel({ ownerKind: 'client'|'chain', ownerPublicId, ownerActive })` (`features/specialPrices`): panel «Precios especiales» de la ficha del cliente (plegado por omisión) y de la cadena. Se protege solo (módulo `SALES_ORDERS` y `sales.view|sales.pricelist`; sin ellos no se pinta); alta, cambiar y quitar (con `ConfirmDialog`) dentro de `sales.pricelist`. Tabla local (todo llega en una respuesta, sin `exportRows`) que bajo 900 px **de panel** (`useElementWidth`) pasa a tarjetas. En el cliente: sección «De su cadena» en solo lectura con enlace y chips de las listas normales que lo alcanzan. Hooks en `specialPricesApi.ts` (`useSpecialPrices`, `useSpecialPriceActions`), reglas puras en `specialPriceRules.ts`, estilos `spx-*`. El precio es ANTES del IVU.
- `ChainOffersPanel({ chainPublicId })` (`features/chains`): «Ofertas» de la cadena, solo lectura (`GET /offers?chainPublicId=`). `ChainPicker({ label, exclude, onPick })`: selector de cadenas activas para listas y ofertas.
- Editor de ofertas: cajas «Incluir» y «Excluir» (clientes y cadenas); llenar una deshabilita la otra; al agregar a una caja vacía primero `PATCH { audienceMode }` y luego el alta; quitar el último confirma y pasa a ALL (`offerRules.ts`: `offerAudienceKey`, `audienceBoxDisabled`, `modeBeforeAdd`, `isLastMember`). `AudienceChip` es el chip del público. `toOfferRequest` manda solo `audienceMode`.
- Listas de precios: sección «Cadenas», interruptor «Ver también los precios especiales» (`includeSpecial`, se recuerda en `teikem.priceLists.includeSpecial`); una lista dedicada (`isDedicated`) lleva el chip «Precio especial de X», bloquea nombre, fechas y público y enlaza a la ficha del dueño (`specialOwnerLink`); avisos `warnings` como en las ofertas.
- Origen del precio: `priceSourceOf` suma `special` (`CLIENT_LIST`/`CHAIN_LIST`) y `chainName`; `LinePriceOrigin` (en `PriceNotices.tsx`) pinta «Cadena X», «Precio especial», «Oferta X» o «Precio manual» con el precio de lista, desde la línea guardada (`savedLineOrigin`); sin origen guardado no pinta nada. app-cliente no lo muestra.

## Lote 256 — Ruta del vendedor en campo (`features/salesAnalysis`, pestaña `?tab=field`)
Análisis → Análisis de ventas → «Ruta del vendedor» (`sales.analysis.view|sales.analysis.manage` + `SALES_ORDERS`; sin el permiso explica y no consulta). Las jornadas que el vendedor abre en la app móvil («Ruta de visitas»). Solo lectura. La jornada abierta va en `?session=<publicId>` (al cambiar de pestaña se quita).
- `FieldRouteTab.tsx`: filtros (`DateRangeFilter` con `presets={FIELD_PRESETS}`, vendedor de `days.sellers`, ruta de `useSalesRoutes`), `KpiTiles` (11 totales), tabla de jornadas (orden local; chips de modo «Persígueme»/«Solo llegadas», «Abierta», «Se cerró sola»; km «aprox.» si `kmEstimated`; «estimada» si alguna salida lo es), detalle (`RouteMap` con `track` = camino y `plainPins` = visitas numeradas; la tabla de visitas es también el respaldo si el mapa no carga) y cobertura (por vendedor y la lista plana de clientes sin visita). «Exportar a Excel» y «Imprimir» (`@media print` con `body:has(.frt-print)`).
- `fieldRouteApi.ts`: `useFieldDays(query, enabled)`, `useFieldSession(publicId)` (403/404 sin sacar de la pantalla), `useFieldCoverage(from, to, userId, enabled)`, `fetchFieldSessions(ids, batch = 4)` (detalle de varias jornadas al exportar); claves `fieldKeys` bajo `[SA]`.
- `fieldRouteRules.ts` (puro, probado): `FIELD_PRESETS`, `defaultFieldPeriod(ctx)` (últimos 7 días, como el servidor), `periodIssue(range)` (`missing` / `order` / `tooLong` con los textos del servidor), `formatMinutes(min, t)` («45 min», «4 h 05 min»), `formatKm`, `formatMeters`, `modeKey`, `sourceKey`, `endReasonKey`, `endSortValue` (abierta al final), `kmSortValue`, `coverageLevel(pct)` (0–100: ≥ 80 / ≥ 50), `notVisitedRows(coverage)`, `visitStops(visits, label)`, `pathPoints(path)`.
- `fieldRouteExcel.ts` (puro, probado): `fieldSheets({ days, sessions, coverage, t, fmt })` / `buildFieldWorkbook(XLSX, input)` → hojas Jornadas (fórmulas `SUM`), Visitas del período y Cobertura (porcentaje con fórmula y clientes sin visita).
- Estilos `fieldRoute.css` (`frt-*`): tarjetas más angostas (dos por renglón a 360 px), `frt-est` (marca «aprox.»/«estimada»), `frt-sel` (fila elegida), `frt-cov` (barra de cobertura). Solo variables del tema.

## Lote 257 — Cuentas por cobrar y morosidad (`features/salesAnalysis` pestaña `?tab=receivables`, `features/sales/overdue`, `features/clients`, `features/system/settings`)
Análisis → Análisis de ventas → «Morosidad» (`sales.analysis.view|manage` + `SALES_ORDERS`): la foto del último reporte «Facturas abiertas» de QuickBooks confirmado. Sub-secciones en `?sec=` (`report` | `pending` | `import`, esta solo con `sales.receivables.import`) y el cliente abierto en `?arClient=`.
- `receivablesApi.ts`: `useArReport(query, enabled)`, `useArClient(publicId)`, `useArPending()`, `useArBatches()`, `useArImport()` (multipart; la simulación no invalida nada, la confirmación invalida `[SA]` y el resumen del cliente), `useArLink()`, `fetchArClients(ids, batch = 4)` (detalle para el Excel); claves `arKeys` bajo `[SA, 'ar']`.
- `receivablesRules.ts` (puro, probado): tipos del API, `ArFilters`/`DEFAULT_AR_FILTERS`/`arQuery(filters, decimal)` (ruta/representante `'0'` = «sin»), `parseMinOverdue`/`minOverdueIssue`, `groupFilter(groupBy, key)` (clic en un grupo), `snapshotState`, `agingParts`/`agingTotal`, claves de códigos (`decisionKey`, `guardModeKey`, `originKey`, `itemTypeKey`, `pendingReasonKey`, `collectionKey`, `conflictKey`), `importFormData(input)` (un campo `markToConfirmAsPaid` por número), `largeChangeOf(err)` (409 `large_change`), `simulationKey`/`canConfirm` (confirmar solo tras simular lo mismo), `sortBatches`.
- `receivablesExcel.ts` (puro, probado): `arSheets(input)` / `buildArWorkbook(XLSX, input)` → Resumen, Grupos (si no es por cliente), Clientes, Facturas, Créditos y Pendientes, con fórmulas y su valor.
- Estilos `receivables.css` (`arx-*`), solo variables del tema; impresión con `body:has(.arx-print)`.

| Pieza | Props | Uso |
|---|---|---|
| `AgingBar` (`ArParts.tsx`) | `aging`, `label`, `table?` | barra apilada de antigüedad (al día, 1–30, 31–60, 61–90, +90) con leyenda y, con `table`, la tabla de montos y porcentajes. `<AgingBar aging={d.aging} label={t('…')} table />` |
| `SnapshotLine` | `snapshot`, `compact?` | «Cobros al {fecha}» con la antigüedad del dato; desactualizado = aviso fuerte (`role="alert"`); sin foto lo dice. `<SnapshotLine snapshot={report.snapshot} />` |
| `ArInvoicesTable` / `ArCreditsTable` | `rows`, `label` | facturas con saldo de un cliente (vencimiento con marca «vence distinto», días vencida, origen conciliada/externa) y sus créditos. `<ArInvoicesTable rows={d.invoices ?? []} label={t('…')} />` |
| `OriginChip`, `DecisionChip`, `DueDiffMark` | `origin` / `decision` / `teikem, quickBooks` | chips de origen y de decisión (NONE/WARN/BLOCK) y la marca de diferencia de vencimiento |
| `ClientReceivablePanel` (`features/clients`) | `client` | panel «Cuentas por cobrar» de la ficha y el «Bloqueo por vencido» (PATCH del perfil con `overdueGuard`; solo lectura sin `clients.update`); se protege solo (módulo + `clients.read|sales.view`). `<ClientReceivablePanel client={client} />` |
| `SettingsOverdueSection` (`features/system/settings`) | `settings`, `canEdit` | Ajustes → Operación → «Clientes con facturas vencidas» (PUT `/tenant/settings` con los cinco campos; reglas puras en `overdueSettings.ts`). `<SettingsOverdueSection settings={s} canEdit={canEdit} />` |
| `OverdueClientNotice` (`features/sales/overdue`) | `clientPublicId` | aviso al escoger el cliente (asistente y ventana de la orden): chip «Vencido $X» + «(la más vieja lleva N días)» y, con BLOCK, que no se podrá solicitar. `<OverdueClientNotice clientPublicId={id} />` |
| `OverdueBlockedNotice` | `block`, `canOverride`, `onAuthorize?`, `disabled?`, `children?` | el bloqueo al solicitar (mensaje del servidor tal cual) y «Autorizar y solicitar» con confirmación (`orders.overdue_override`). **Punto de extensión del Lote 258**: `children` se pinta para quien no puede autorizar (p. ej. «Pedir autorización»). `<OverdueBlockedNotice block={b} canOverride={can} onAuthorize={() => send(true)} />` |
| `OverdueWarnNotice` | `overdue` (`SalesOverdueDto`) | el aviso que deja seguir (WARN, o BLOCK ya autorizado) de la disponibilidad o de la respuesta |
- `overdueRules.ts` (puro): `overdueBlockOf(err)` (422 `overdue_blocked` → `{ overdue, oldestDays, message }`), `overdueBlockFromCheck(check.overdue)`, `overdueWarning(o)`, `overdueNotice(receivable)`; `overdueApi.ts`: `useClientReceivable(publicId)` (clave `[CLIENT_RECEIVABLE, publicId]`, 403/404 sin sacar de la pantalla).
- `AvailabilityDialog` (ventana de la orden y asistente) ya muestra el vencido de `check.overdue` y un 422 al solicitar; `onRequest(allowBackorder, overrideCredit, overrideOverdue)`. `submitOutcome` del asistente devuelve `'overdue'` para el 422 y abre el mismo diálogo.

## Lote 258 — Autorización de ventas a clientes con facturas vencidas (`features/sales/authorizations`, `features/clients`, `features/system`, `features/salesAnalysis`)
Ventas → «Pendientes de autorización» (`?tab=authorizations`; `orders.overdue_override` ve la cola de la compañía, el vendedor con `sales.create` solo las suyas con `mine=true`); el detalle se abre con `?request=<id>` (los avisos del servidor enlazan ahí y a `?order=<id>`). Un borrador que espera autorización (`awaitingAuthorization`) no se edita: `OrderModal` lo abre en solo lectura y el asistente no lo retoma.
- `salesAuthApi.ts`: `useAuthQueue(query, skip, take)` + `authQueuePageReader(query)` (para `exportRows`), `useAuthRequest(id)`, `useSalesAuthMutations()` (`request`, `withdraw`, `approve`, `reject`), `useClientPromises(clientId)` + `usePromiseMutations()` (`grant`, `revoke`), `useUserAuthLimit(userId)` + `useUserAuthLimitMutations()` (`set`, `remove`). Claves `authKeys` (la cola y el detalle bajo `['sales', 'auth']`); toda decisión invalida `['sales']`, las promesas, el resumen del cliente (`CLIENT_RECEIVABLE`) y la Morosidad.
- `salesAuthRules.ts` (puro, probado): `timeLeft(expiresAtUtc, nowMs)` / `timeLeftParts` («2 d 3 h», «5 h 20 min», «Caducó»), `orderAuthKind(order)` (`pending` | `rejected` | `expired` | `approved` | `withdrawn` | `none`), `rowAbility(item)` (`can` | `higherLimit` = «Requiere un tope mayor» | `mine` | `decided`), `queueQuery(filters, canAuthorize)`, `limitExceededOf(err)` (422 `overdue_authorization_limit_exceeded` → `{ kind, amount, limit, message }`), `exceedsLimit`, `parseAmount(text, decimal)`, `amountIssue`, `promiseDateIssue`, `promiseIssues` (fecha Y monto obligatorios), `promiseRequest`, `maxPromiseDate`, `limitIssue`, `expiryHoursValid` (1–720), `requiredNoteIssue`, `oldestInvoices(invoices, n)`.
- `overdueRules.ts` (Lote 257) ahora lee del 422 `overdue_blocked` y de `check.overdue` lo del Lote 258: `canRequestAuthorization`, `pendingRequestId` y `promise` (`{ publicId, validUntil, remaining }`); solo aparecen si el servidor los manda. `OverdueBlockedNotice` dice si hay una solicitud pendiente (a quien autoriza le da «Revisar la solicitud» en vez de «Autorizar y solicitar») y la promesa que no alcanza; `OverdueWarnNotice` avisa cuando una promesa cubre la orden (`coveredByAuthorization`).
- `AvailabilityDialog` acepta `onAuthorizationRequested(item)` (sin él, `onDone`); `OrderBadges` acepta `awaitingAuthorization` (chip «Pendiente de autorización»).
- Estilos `salesAuth.css` (`sau-*`), solo variables del tema.

| Pieza | Props | Uso |
|---|---|---|
| `RequestAuthorizationAction` | `block`, `order: { publicId, number? }`, `onRequested(item)`, `disabled?` | lo que va como `children` de `OverdueBlockedNotice` para quien no puede autorizar: «Ya hay una solicitud pendiente» o el botón «Pedir autorización» (con `sales.create`) que abre el diálogo. `<OverdueBlockedNotice block={b} canOverride={false}><RequestAuthorizationAction block={b} order={o} onRequested={done} /></OverdueBlockedNotice>` |
| `RequestAuthorizationDialog` | `open`, `order`, `onClose`, `onDone(item)` | nota opcional (500) → `POST …/request-authorization`; errores del servidor tal cual. `<RequestAuthorizationDialog open={open} order={o} onClose={close} onDone={done} />` |
| `OrderAuthorizationBanner` | `order` (`awaitingAuthorization`, `authorization`) | la autorización en la ficha de la orden: pendiente (cuenta atrás, nota, «Retirar solicitud», «Revisar la solicitud» para quien autoriza), rechazada con el motivo, caducada, retirada o autorizada. `<OrderAuthorizationBanner order={order} />` |
| `AuthorizationsTab` | `onOpenOrder?(orderPublicId)` | la cola paginada por el servidor (filtro Pendientes/Todas, «Solo las que pedí», buscador, tope propio) y el detalle por `?request=`. `<AuthorizationsTab onOpenOrder={setOpenId} />` |
| `AuthRequestDetailModal` | `requestId`, `onClose`, `onOpenOrder?` | detalle (vencido por antigüedad, facturas más viejas, crédito, promesa, tope) con Autorizar (`ApproveDialog`: comentario, casilla de promesa con fecha y monto obligatorios, confirmación, backorder/crédito si el servidor lo pide, 422 del tope tal cual), Rechazar (`RejectDialog`, motivo obligatorio) y Retirar. `<AuthRequestDetailModal requestId={id} onClose={close} />` |
| `PromiseFields` | `idPrefix`, `draft`, `onChange(patch)`, `issues`, `myLimit`, `showNote?` | «Hasta la fecha» + «Hasta el monto» (+ nota) con «Su tope…» y el aviso si el monto pasa del tope. `<PromiseFields idPrefix="x" draft={d} onChange={patch} issues={i} myLimit={500} />` |
| `GrantPromiseDialog` | `open`, `clientPublicId`, `clientName`, `myLimit`, `current?`, `onClose` | «Autorizar a vender a …» (ficha del cliente e informe de Morosidad); avisa que reemplaza la vigente. `<GrantPromiseDialog open clientPublicId={id} clientName={n} myLimit={d.myLimit} onClose={close} />` |
| `AuthStatusChip`, `AbilityChip`, `ExpiresIn`, `MyLimitText`, `PromiseStatusChip` (`AuthParts.tsx`) | `status` / `ability` / `expiresAtUtc, prefix?` / `limit` / `status` | chips y textos comunes; `ExpiresIn` se refresca solo (`useNow`). `<ExpiresIn expiresAtUtc={r.expiresAtUtc} />` |
| `ClientPromisePanel` (`features/clients`) | `client` | panel «Promesa de pago» de la ficha (verla: `orders.overdue_override` o `sales.analysis.view/manage`; dar y revocar: `orders.overdue_override`). `<ClientPromisePanel client={client} />` |
| `UserAuthLimitSection` (`features/system`) | `userId` | «Tope de autorización de ventas con vencido» en la ficha del usuario (`admin.users` + `SALES_ORDERS`; PUT/DELETE). `<UserAuthLimitSection userId={user.id} />` |
- Ajustes → Operación → «Clientes con facturas vencidas» agrega «Horas para que caduque una solicitud de autorización» (`authRequestExpiryHours`, 1–720) en `SettingsOverdueSection` / `overdueSettings.ts`.

## Lote 260 — La forma de pago de una orden no puede ser más flexible que la del perfil del cliente (`features/sales`)
El catálogo del pedido (`useSalesCatalog(clientPublicId)`, `GET /sales-orders/catalog?clientPublicId=`) trae `clientPaymentTerm(Label)`, `allowedPaymentOptions` (lista corta), `paymentOptions` (todas, con `isLooser`) y `canLoosenPayment` (permiso `sales.payment.loosen`). El asistente (`ClientStep`), la ventana de la orden (`OrderModal`, borrador) y «Modificar la orden» (paso Términos) usan la misma regla; sin esos campos (servidor anterior, sin cliente) todo queda como antes.
- `paymentChoice.ts` (puro, probado): `paymentPolicy(catalog, stored?)` → `{ canLoosen, options, clientTermLabel, readOnly }` o `null` (sin regla); `methodChoices(policy)` / `termChoices(policy, method)` (con `isLooser` e `isStored`); `isLooserChoice`, `needsPaymentNote(policy, method, term, stored?)` (más flexible Y distinta de la guardada: la forma que ya tiene la orden no se revisa si no cambia), `keepPaymentNote(note, needed)` (volver a una permitida limpia el motivo), `paymentNoteIssue(note, needed)` (`paymentNoteRequired` | `paymentNoteMax`, 300), `paymentNoteForRequest`, `optionText`, `samePayment`, `paymentServerErrors(errors)` (403 `paymentMethod` y 400 `paymentChangeNote`, también con `terms.`).
- Reglas del asistente: `WizardState.paymentChangeNote`, `withPaymentNote(s, needed)`, `StepContext.paymentNoteNeeded`; `stepRequest` manda `paymentChangeNote` recortado si hay. `OrderDraft.paymentChangeNote` (`toRequest`) y `TermsDraft.paymentChangeNote` (`buildTerms` lo manda solo con la forma que cambia). `serverText` traduce los bloqueos nuevos de la vista previa.
- `OrderBadges` acepta `paymentLoosened` y `paymentChangeNote` (chip «Pago más flexible», el motivo en el título); la ficha agrega el renglón «Motivo de la forma de pago». Quién lo autorizó no viene en el DTO (queda en la bitácora de la orden).
- Estilos `paymentFields.css` (`pyc-*`), solo variables del tema. Pruebas: `paymentTestApi.ts` (`NET30_OPTIONS`, `net30Catalog(canLoosen)`) es solo para pruebas.

| Pieza | Props | Uso |
|---|---|---|
| `PaymentFields` | `idPrefix`, `policy`, `method`, `term`, `note`, `noteNeeded`, `onMethod`, `onTerm`, `onNote`, `labels` (`payment`, `paymentNone`, `term`, `termNone`), `fallbackMethods`, `fallbackTerms`, `disabled?`, `serverErrors?`, `noteError?`, `methodExtra?` | devuelve los campos sueltos (`.f`): forma (o solo lectura con la explicación si hay una sola), término (con crédito) y el motivo obligatorio (hasta 300) cuando hace falta; las más flexibles llevan «· más flexible que la del cliente». `<div className="r2"><PaymentFields idPrefix="so" policy={p} method={m} term={t} note={n} noteNeeded={needsPaymentNote(p, m, t, stored)} onMethod={setM} onTerm={setT} onNote={setN} labels={l} fallbackMethods={methods} fallbackTerms={terms} /></div>` |

## Lote 261 — Confirmación del envío del pedido de venta (`features/sales/wizard`, `features/system/audit`, `kernel/api`, `kernel/ui`)
**2026-12-30: en la web «Enviar pedido» NO pide contraseña** (`POST /submit` con `authMethod: 'WEB'`, lo pone `useWizardMutations().submit`; el formulario clásico solicita con `/request`, también sin contraseña). La política de la compañía (`TenantSettingsDto.salesSubmitReauthMode`: `ALWAYS`, `WINDOW`, `TRUSTED_NETWORK`) vale en la app del teléfono; aquí solo se configura.
- `submitAuthRules.ts` (puro): `SUBMIT_REAUTH_MODES`, `normalizeSubmitMode(v)` (desconocido = ALWAYS), `submittedWithAuthOf(v)` (`PASSWORD` | `BIOMETRIC` | `SESSION` | null: en la web no hay dato y la ficha no pinta nada), `trustedNetworkNotice(mode, featureEnabled, activeNetworks)`.
- Política: `PolicyValues.salesSubmitReauthMode` (`toPolicyValues`, `policyRequestBody` solo si cambió); el control vive en `CompanySessionsTab` (con el módulo SALES_ORDERS; clases `aud-submit*`) y el panel de IPs preferidas queda dentro de `#aud-trusted-networks` (ancla de «Ir a IPs preferidas»). La ficha de la orden pinta «Confirmación del envío» (`so-submitted-fact`).

| Pieza (núcleo) | Firma | Uso |
|---|---|---|
| `NO_STEP_UP_HEADER` (`kernel/api/client.ts`) | cabecera `'X-Teikem-No-Step-Up'` | una llamada que maneja ella misma el 403 `aal2_required`: el cliente no abre el modal de reautenticación ni reintenta, y quita la cabecera antes de salir. `api.POST(url, { params, body, headers: { [NO_STEP_UP_HEADER]: '1' } })` |
| `useFormFieldName` (`kernel/ui`, `formContext.ts`) | `(name: string) => void` | un control propio dentro de `<Form>` (p. ej. un `<fieldset>` de radios con `register`) que pinta él mismo su error: `<Form>` deja de repetir arriba el error del servidor de ese campo. `function ModeGroup() { useFormFieldName('mode'); const { register, formState } = useFormContext(); return <fieldset>…</fieldset> }` |

## Lote 262 — Recibo: vencimiento obligatorio en productos por lote y recibo repartido (`features/warehouse`)
Servidor: `docs/lote262-decisiones.md`; manual: capítulo 71 §10 «En pantalla (web)». Producto **LOT** = el lote y su vencimiento son obligatorios al capturar (asterisco, `aria-invalid`, mensaje exacto `warehouse.lineRules.lotExpiryRequired`); en un recibo `RETURN` la pantalla no lo exige (el servidor solo si el lote nace). Vencido o a ≤ 30 días: **solo aviso**. «Repartir» se ofrece en **todo** recibo abierto (con o sin documento, directo o con acomodo; no serie ni cruce de plataforma) y usa `POST /receipts/{publicId}/lines/{lineId}/split`. Las hermanas (mismo `asnLineId`) van agrupadas en la rejilla.

| Pieza | Props / firma | Uso |
|---|---|---|
| `lineRules.ts` | `receiptLineIssues({ …, lotHasExpiry?, isReturn? })` (nuevo issue `{ field: 'lotExpiryDate', code: 'lotExpiryRequired' }`), `lotExpiryRequired(tracking, isReturn?)`, `EXPIRY_WARNING_DAYS` (30), `daysBetween(a, b)`, `lotExpiryWarning(expiry, today)` → `{ code: 'lotExpired' \| 'lotExpiredOne' \| 'lotExpiresToday' \| 'lotExpiresSoon' \| 'lotExpiresSoonOne', days } \| null` | espejo de `ReceiptRules.ExpiryRequired`/`ExpiresSoon`. `const w = lotExpiryWarning(row.lotExp, tenantToday())` → `t(\`warehouse.lineRules.${w.code}\`, { days: w.days })` |
| `LotExpiryNotice` (`LotExpiryNotice.tsx`) | `expiry` ('YYYY-MM-DD' o vacío), `id?` | chip ámbar (por vencer) o rojo (vencido) contra el día de la compañía; nada si vence después de 30 días. `<LotExpiryNotice expiry={watched?.[i]?.expiryDate} />` |
| `receiptLineEdit.ts` | `LineRow` + `lotExpiry`, `postedQty`, `documentExpected`; `RowField` + `'lotExp'`; `RowsMode.isReturn?`; `linePayload(row, manual, isReturn?)`; `rowMissingLot(row, isReturn?)`, `missingLots(rows, isReturn?)`; `confirmBlockers(rows, isOpen, manual, direct, isReturn?)` → nuevo `'lotMissing'` | con documento, `reconcileRows` toma lo esperado que repartió el servidor aunque la fila tenga algo tecleado. `t(\`…blockers.${b}\`, { n: b === 'lotMissing' ? missingLots(rows, isReturn) : missingTargets(rows) })` |
| `receiptLineGroups.ts` | `groupLineRows(rows)` → `LineGridItem[]` (`{ kind: 'group', key, asnLineId, sku, productName, documentExpected, received, parts }` \| `{ kind: 'line', key, row, part, group }`), `groupVariance(head)`, `siblingCount(rows, row)` | filas de `ReceiptLinesEditor`: fila principal + «↳ parte n» debajo; las columnas ordenan las partes con el valor de su fila principal (orden estable: el grupo no se separa). `const items = useMemo(() => groupLineRows(state.rows), [state.rows])` |
| `receiptSplit.ts` | `SPLIT_MAX_PARTS` (20), `SPLIT_MIN_PARTS` (2), `canSplitRow(row)`, `splitContextOf(line, isReturn)`, `initialSplitParts(line)`, `partFromLine(line, qty)`, `canAddPart(parts, receiptLines)`, `splitPartIssues(parts, ctx)`, `splitTotal(parts)`, `splitRequestBody(parts, ctx, rowVersion)`, `splitFieldFor(serverKey)` (`parts[1].lot.expiryDate` → `parts.1.expiryDate`) | lógica pura del reparto (espejo de `ReceiptSplitRules`). `remapProblemFields(err, splitFieldFor)` |
| `useSplitReceiptLine()` (`api.ts`) | `mutateAsync({ publicId, lineId, body: ReceiptLineSplitRequest })` → `ReceiptDetailDto` | deja la ficha en caché e invalida la lista y las sugerencias de destino. `await split.mutateAsync({ publicId, lineId, body: splitRequestBody(parts, ctx, cached?.rowVersion ?? null) })` |
| `ReceiptSplitModal` | `receipt`, `line: ReceiptLineDto`, `onClose`, `onSaved?(dto)` | una caja (`fieldset.rsp-part`, legend «Parte n») por parte: Cantidad, Posición destino (vacía = la de la línea), Lote y Vencimiento (LOT); «Agregar parte», ✕ (más de dos), suma; 409 recarga la ficha; con tandas la parte 1 no cambia de lote. Los errores ya pintados se retraducen al cambiar el idioma. `{line && <ReceiptSplitModal receipt={receipt} line={line} onClose={() => setLine(null)} />}` |
| `ReceiptLinesEditor` (cambios) | igual | acción `split` (ícono cuadrícula, «Repartir en varias posiciones o lotes») sin las condiciones `manual`/`direct`; acción `removePart` (✕, «Quitar esta parte») en las hermanas sin tandas; `LotMeta` bajo el producto (lote, vencimiento, aviso, «Destino P-01» con acomodo, «Falta el lote…»); vencimiento con asterisco en la captura en la línea. Clases: `rlx-*` (lote), `rlg-head`/`rlg-part`/`rlg-part-label`/`rlg-count` (hermanas), `rsp-*` (modal) en `warehouse.css` |
| `ReceiptLineCaptureModal` / `AsnCreateModal` (cambios) | igual | «Lote y series»: Vencimiento `required` en LOT (no en `RETURN`) + `LotExpiryNotice`; el error `line.lot` del servidor va bajo Lote. Aviso de llegada: con número de lote, Vencimiento `required` y «Indique el vencimiento del lote.» (`warehouse.asns.errors.expiryRequired`, clave del servidor `lines[i].expiryDate`) |

## Lote 263 — Despacho por orden: modo, hora de corte por nivel, zona forzada y zona/día de la orden de venta (`features/sales`, `features/fleet`, `features/clients`, `features/system/settings`, `features/warehouse`)
Servidor: `docs/lote263-decisiones.md`; manual: capítulo 72 «En pantalla (web)». Textos en `salesZone.*` (es/en). Clases propias `szn-*` (`sales.css`). La zona y el día los calcula SIEMPRE el servidor; la web solo los pinta y filtra.

| Pieza | Props / firma | Uso |
|---|---|---|
| `dispatchZoneRules.ts` (puro, probado) | `DispatchZoneInfo` (campos de zona/día de `SalesOrderListItemDto` y `SalesOrderDto`), `dispatchDayOf(info, today)` → `{ kind: 'today' \| 'later', date, late } \| null` (solo con `dispatchDay` TODAY/LATER), `zoneLabel(info)`, `NO_ZONE` ('none'), `zoneFilterQuery(levels, zones)` → `{ zoneGroupIds?, zoneIds?, noZone? }`, `dispatchExportText`, `dispatchSortValue`, `parseCutoff(text)` (espejo de `ZoneGroupRules.ParseCutoff`), `cutoffRequest(noCutoff, text, current)` → `{ body: { cutoffTime? \| clearCutoff? }, error: 'required' \| 'invalid' \| null }`, `assignZonesCounts(result)` | `const q = zoneFilterQuery(f.levels, f.zones)`; `const day = dispatchDayOf(order, f.today())` |
| `DispatchZoneBadges` (`DispatchZoneBadges.tsx`) | `info: DispatchZoneInfo`, `detail?` (ficha: nombre de la zona, «ISLA · corte 11:00 a. m.», «Forzada por el cliente», «Sin zona») | chips de zona, nivel, «Sale hoy» / «Sale jue, 10 dic» y «Entró después del corte»; en la lista una orden sin zona ni día pinta «—». `<DispatchZoneBadges info={o} />` / `<DispatchZoneBadges info={order} detail />` |
| `DispatchDayBadges` | `info: DispatchZoneInfo` | solo el día (para el tablero del Lote 264). `<DispatchDayBadges info={row} />` |
| `useZoneGroupOptions(enabled)` (`fleet/api.ts`) | `GET /zone-groups` con `handleAccessDenied: false` y clave propia | niveles para un filtro de otra pantalla (sin fleet.view/CATALOG falla en silencio). `const levels = useZoneGroupOptions(useCan('fleet.view'))` |
| `SettingsDispatchModeSection` (`system/settings`) | `settings`, `canEdit` | Ajustes → Operación → «Modo de despacho» (BATCH/ORDER, `PUT /tenant/settings`); `dispatchModeOf(settings)` y `SALES_DISPATCH_MODES` (`dispatchMode.ts`, puro) leen el modo (otro valor = BATCH). `{sales && <SettingsDispatchModeSection settings={settings} canEdit={canEdit} />}` |
| Filtros de Órdenes de venta | `OrdersFilterState.levels` / `.zones` (`'none'` = sin zona) | «Nivel de zona» y «Zona de despacho» (solo con fleet.view); van al servidor y a `exportRows`. Columna `dispatch` («Zona y día») |
| `ZoneLevelsPanel` (cambios) | igual | columna «Corte», campo «Hora de corte» con el interruptor «Sin corte» (`input type="time"`), botón **«Recalcular zonas»** (modal con «todas» = `all=true`; resultado de envíos y órdenes de venta). `useZoneGroupMutations().assignOrders` invalida también la clave `'sales'` |
| `ClientProfilePanel` (cambios) | igual | «Zona de despacho forzada» (con el módulo de ventas): select de zonas (fleet.view) o código escrito; `ProfileValues.forcedDispatchZoneCode` y `buildProfileRequest` (vacía = `clearForcedDispatchZone`) |
| `CollectPanel` (cambios) | igual | con `dispatchRequirement` ≠ FREE la recolección libre también se bloquea (D-11): aviso con el mismo texto del 409 del servidor (`salesZone.collectBlocked.*`) y botón deshabilitado |

## Lote 264 — Tablero de despacho por orden, documento DSP-##### y «Un solo correo para todos» (`features/warehouse/dispatchBoard`, `kernel/ui/dispatchDocPdf`, `features/notifications`)
Servidor: `docs/lote264-decisiones.md`; manual: capítulo 73 §12 «En pantalla (web)». Textos `dispatchBoard.*`, `ui.dispatchDoc.*` y `notifications.rules.form.singleMessage*` (es/en). Clases `dspb-*` (`dispatchBoard.css`). En el modo BATCH (`dispatchModeOf(settings) !== 'ORDER'`) `PickBatchListScreen` no cambia.

| Pieza | Props / firma | Uso |
|---|---|---|
| `DispatchBoard` (`dispatchBoard/DispatchBoard.tsx`) | ninguna | lo pinta `PickBatchListScreen` (pestaña Recolecciones) con `salesDispatchMode === 'ORDER'`: arriba `PickDocumentsPanel` (10 filas) / `PickBatchesPanel` sin Maestras ni «Recolectar juntos», «Despacho manual» en `Modal` (warehouse.issue y `dispatchRequirement` FREE); debajo (sales.view + SALES_ORDERS) el filtro único, «Imprimir todas» (todas, en el orden del tablero; más de 100 → `ConfirmDialog` «¿Imprimir las {n} órdenes?» y tandas de 100), las columnas «Sale hoy»/«Sale después» (sin las que esperan la aprobación del cliente: el servidor las deja fuera) y «Despachados» (DataTable de servidor con `exportRows`). `?order=<publicId>` resalta la tarjeta. 2026-12-11: la lista de arriba («Documentos y movimientos», se monta al abrirla por primera vez) y «Despachados» (con su filtro propio Recolectadas + buscador → `dispatchedSearch`) son `Panel collapsible` controlados y salen cerrados; el filtro del tablero ya no lleva Desde/Hasta. Props `folds: DispatchFolds` (`{ top, dispatched, pendingOnly }`) y `onFolds` (setter): el estado vive en `PickBatchListScreen` para que un panel abierto siga abierto al refrescar o cambiar de pestaña (no se recuerda entre visitas). `{orderMode ? <DispatchBoard folds={folds} onFolds={setFolds} /> : <BatchesTab />}` |
| `OrderDispatchContext` / `useOrderDispatch()` (`dispatchBoard/orderDispatchContext.ts`) | `boolean` (false por omisión) | dentro del tablero esconde Empacar y «Unir al envío» (`PickBatchesPanel`, `PickBatchDetailActions`) y despacha sin la pregunta de después (`PickDocumentModal`). `const orderMode = useOrderDispatch()` → `visible: (b) => b.canPack && !orderMode` |
| `useDispatchBoard(query, enabled?)`, `fetchDispatchBoard`, `exportDispatched(query)`, `fetchDispatchDocuments(ids)`, `dispatchBoardKey`, `DISPATCH_BOARD_PREFIX` (`dispatchBoardApi.ts`) | `BoardQuery` = query de `GET /sales-dispatch/board` | la clave cuelga de `warehouseKeys.pickBatches`: toda escritura que refresca recolecciones refresca el tablero. `const board = useDispatchBoard(boardQuery(f, page, size))` → `exportRows={() => exportDispatched({ ...q, skip: undefined, take: undefined })}` |
| `boardRules.ts` (puro, probado) | `BoardFilters`, `emptyBoardFilters(today)`, `boardFiltersActive`, `boardQuery(f, page, size, search?)` («Sin zona» desde Nivel o Zona → `noZone`), `openOrders`, `printAllIds(board, size = PRINT_BATCH)` → `{ ids, batches }` (todas, sin tope), `printBatches(ids, size = PRINT_BATCH)` (tandas de 100 sin cambiar el orden), `whereOf` (`pickup`/`none`/`zone`), `zoneLevelText`, `canCollectItem` (con algo reservado), `batchesText` | `const { ids, batches } = printAllIds(board.data)` |
| `useDispatchDocPrint()` (`useDispatchDocPrint.ts`) | → `{ print(ids): Promise<number>, busy }` | `POST /sales-dispatch/documents` en tandas de 100 (una tras otra, en el orden dado) → UN solo `renderDispatchDocsPdf` → `printWith` (impresora de DOCUMENTOS de la estación: QZ Tray o navegador; teléfono = descarga) con el aviso de `outcomeMessage`; refresca el tablero. `await printer.print([order.publicId])` |
| `dispatchDocPdf.ts` (`kernel/ui/dispatchDocPdf`, no está en el barril) | `renderDispatchDocsPdf({ docs, company?, locale, printedAt? }, { logo?, compress? })` → `jsPDF`; puras: `dispatchDocAddress`, `dispatchDocZone`, `dispatchDocDay`, `dispatchDocLotText`, `dispatchDocPackLines(quantity, packName, packQty)` (2026-12-30: «= 3 × Paquete de 6» y «+ 2 sueltas» en chico bajo la cantidad; `[]` si no llega a un empaque completo), `dispatchDocRows`, `dispatchDocTotals`, `dispatchDocBarcodes` (orden y documento, Code 128 con módulo 0.25–0.5 mm), `dispatchDocBarcodeWidth`, `dispatchDocFileName`, `dispatchDocPageText`, `isPickup` | carta vertical: banda con el logo de la compañía, DSP-##### grande, orden, URGENTE, dos códigos de barras (decodificados con zxing), Cliente / Entregar en o Recoge / Despacho, líneas con lotes, IVU por componente y totales en dinero de la compañía; pie «DSP-… · OV-… — Página X de Y» por documento; varios documentos = un PDF con hoja nueva por documento. `const doc = await renderDispatchDocsPdf({ docs, company, locale: lang }, { logo })` |
| `SalesDispatchFlow` (cambio) | `skipNext?: boolean` | sin «¿Qué sigue con lo despachado?»: al despachar termina (invalida recolecciones e inventario). `<SalesDispatchFlow orderPublicId={id} skipNext onClose={…} onDone={…} />` |
| `CollectPanel` (cambio) | `manualOnly?: boolean` | solo «Despacho manual», sin el interruptor ni el `Panel` alrededor (para una ventana). `<CollectPanel manualOnly onCollected={…} />` |
| `PickDocumentsPanel` (cambio) | `initialPageSize?: number` (25); 2026-12-11: `onTotal?(n)`, `defaultPendingOnly?: boolean` (false), `onPendingOnlyChange?(v)` | filas por página al abrir; el total para un resumen; «Solo con pendiente por sacar» marcado al abrir (el tablero por orden lo manda en `true`) y aviso de cada cambio. `<PickDocumentsPanel initialPageSize={10} defaultPendingOnly onPendingOnlyChange={set} />` |
| `PickBatchesPanel` (cambio, 2026-12-11) | `onTotal?(n)` | avisa el total de la consulta (resumen del panel plegado del tablero). `<PickBatchesPanel onTotal={setMoves} />` |
| `ruleForm.ts` / `RuleModal` (cambios) | `ChannelForm.singleMessage`, `SINGLE_MESSAGE_CHANNEL` ('EMAIL'), `serverErrorText(problem)` | casilla «Un solo correo para todos los destinatarios» solo en el canal Correo (`.nr-single`); `buildRequest` manda `singleMessage` por canal; el 400 del servidor (`errors.channels`) se muestra tal cual |

## Lote 269 — Fecha del documento en el recibo y en la orden de compra (`features/warehouse`, `features/system/settings`)
Servidor: `docs/lote269-decisiones.md`; manual: capítulo 76 §10 «En pantalla». Textos `docDate.*` (es/en). Clases `rdt-*` (recibo) y `pod-*` (orden de compra) en `warehouse.css`. El servidor es el árbitro: la pantalla repite las reglas 1 a 3 con su mensaje exacto; la de la corrida de compras viva y la de las tandas solo las sabe él (su 422 sale tal cual).

| Pieza | Props / firma | Uso |
|---|---|---|
| `receiptDate.ts` (puro, probado con los vectores de `ReceiptDateRulesTests.cs`) | `receiptDateIssue(date, today, backdateDays, canBackdate, captureDay?)` → `{ code: 'future' \| 'tooOld' \| 'beyondLimit', status, … } \| null`, `receiptDateIssueMessage(issue)` → `{ key, params }`, `earliestAllowed`, `minReceiptDate`, `shiftIsoDay`, `backdateDaysOf`, `backdateDaysError`, `receiptDateForCreate(value, today)` (hoy = null: el día en que se confirme), `receiptDatePatch(value, current, today, locked)` (`receivedDate` / `clearReceivedDate`), `documentDateOf(h, localDayOf)`, `isBackdatedReceipt`, `showRecordedAt`, `receiptDateLocked(batches)`; orden de compra: `orderDateIsFuture`, `expectedBeforeOrder`, `purchaseOrderDatesPatch(values, po, canChange)` (`orderDate` / `expectedDate` / `clearExpectedDate`, solo lo que cambió); constantes `RECEIVE_BACKDATE_PERM`, `RECEIPT_BACKDATE_*` | `const issue = receiptDateIssue(v.receivedDate, today, days, canBackdate)` → `const m = receiptDateIssueMessage(issue); t(m.key, m.params)` |
| `useReceiptDateLimits()` (`useReceiptDateLimits.ts`) | → `{ today, backdateDays, canBackdate, min }` (`tenantToday()`, `receiptBackdateDays` de `useTenantSettings`, `useCan('warehouse.receive_backdate')`) | `const limits = useReceiptDateLimits()` |
| `ReceiptDateField` | `limits`, `locked?`, `lockedValue?` | campo `receivedDate` dentro de un `<Form>`: `DateInput min max=hoy` con la ayuda del límite; `locked` (tandas) = solo lectura con «quedó fija con la primera tanda». `<ReceiptDateField limits={limits} locked={dateLocked} lockedValue={h?.receivedDate} />` |
| `ReceiptHeaderModal` / `ReceiptDetailPanel` / `ReceiptMasterList` / `receiptExport` (cambios) | igual | alta y edición con «Fecha de recepción»; ficha: «Fecha de recepción» (abierto sin fecha: «Hoy (el día en que se confirme)»), «Registrado el» si difiere y chip «Con fecha anterior»; el diálogo de «Confirmar recibo» y de la tanda dice «Se registrará con fecha de recepción …» (una fecha ya puesta no se vuelve a revisar al confirmar, como en el servidor). Lista: «Recibido {fecha}» y el chip; exportación con Recibido el / Fecha de recepción / Registrado el / Con fecha anterior |
| `kardexView.ts` (cambios) | `movementAt(r)` (= `effectiveAtUtc ?? createdAtUtc`), `recordedApart(r, localDayOf)` | Fecha y Hora del Kárdex son las efectivas; columna `recorded` («Registrado», solo en `KARDEX_COLUMNS`) y «Registrado el» en `KardexTransactionModal` cuando se registró otro día. `useKardexColumns(['date', 'time', …, 'recorded'])` |
| `PurchaseOrderListScreen` / `PurchaseOrderDetailScreen` (cambios) | igual | «Fecha de la orden» (hoy por omisión, `max` hoy, futura → mensaje exacto; en la ficha se revisa solo si cambió) y «Quitar fecha esperada» (`clearExpectedDate`); el 409 «en QuickBooks» sale en el aviso del formulario tal cual |
| `SettingsReceiptBackdateSection` (`system/settings`) | `settings`, `canEdit` | Ajustes → Operación → «Recibos con fecha anterior» (WMS_LOTSERIAL, `admin.tenant`): `receiptBackdateDays` 0 a 365 por `PUT /tenant/settings`; el 400 bajo el campo. `{wms && <SettingsReceiptBackdateSection settings={settings} canEdit={canEdit} />}` |

## Sugerencias de ofertas (2026-12-23, `features/offerSuggestions`)
- Pantalla `/money/offer-suggestions` (`sales.pricelist`, SALES_ORDERS; sin entrada en el menú: se abre desde Precios y ofertas y desde Análisis de ventas). Pestañas `?tab=dismissed|criteria`. La lista llega completa (`GET /offer-suggestions`) y se filtra en pantalla.
- `offerSuggestionsApi.ts`: `useOfferSuggestions`, criterios, descartadas y acciones. `offerSuggestionsRules.ts` (puras): `reasonText` (la frase de cada motivo), `inCategory` (con subcategorías), `proposedName`, `suggestedAudience`, `missingPartners`, `priceIssue`.
- `CreateOfferDialog` crea el borrador y la pantalla abre `OfferEditorModal`. Clases con prefijo `osg-`.

## Venta por paquete en el pedido y empaque en las líneas (2026-12-30, `features/sales`, `features/warehouse`)
- `PackQtyFields` (`features/sales/PackQtyFields.tsx`): cantidad de un producto que se vende solo por paquete PARA ESE CLIENTE: «Paquetes» y «Unidades» amarradas y + / − de a paquete. Props `sku`, `name`, `pack`, `quantity` (texto en UNIDADES), `onSet(units)`, `disabled?`, `keepOne?` (el − no baja del primer paquete), `fill?` (sin + / −, a lo ancho de un formulario). Lo usan el pedido guiado (lista, oferta, carrito), el formulario completo, «Modificar la orden», la adición y «Confirmar» lo pendiente; sin regla, cada pantalla pinta su casilla de siempre.
- Precio por paquete de una oferta (2026-12-30, parte 3): `lineMath(cantidad, precio, pack)` y `agreedPack(precio, hoy, copia)` (`features/sales/packDiscountRules.ts`) dan importe, descuento, paquetes y neto IGUAL que el servidor (la regla es `packDiscount`, `features/warehouse/offerPackRules.ts`); se pintan con `PackOfferHint` («Paquete de 3 por $5.00»), `LinePackMath` (la cuenta del renglón que se escribe) y `PackDiscountValue` (la celda del descuento), de `features/sales/PackDiscountParts.tsx`. **`lineSubtotal` del API es el NETO**; el importe bruto es `lineAmount` (`grossOf(línea)`) y el descuento `discountAmount`: ninguna pantalla multiplica cantidad × precio de una línea guardada.
- `PackError` / `usePackErrorText()` (mismo archivo): el mensaje de no múltiplo, igual al del servidor. Puras en `wizard/wizardRules.ts`: `packOf(item)` (`salePackQty`, o `packQty` si no viene; `null` = suelto), `unitsToPacks`, `packsToUnits`, `packStep`, `syncCart` (al cambiar de cliente, precio y regla van juntos).
- La regla se lee SIEMPRE del catálogo del cliente (`catalogItemOf(catalog, productId)`), nunca de la ficha del producto.
```tsx
const pack = packOf(catalogItemOf(catalog, productId))
{pack ? <PackQtyFields sku={sku} name={name} pack={pack} quantity={qty} onSet={setQty} /> : <input … />}
<PackError sku={sku} pack={pack} quantity={qty} />
```
- `useProductPacks(sources, use)` (`features/warehouse`): `sources` son las líneas del API tal cual (ya traen su empaque: no hace falta `inventory.view`) o ids de producto; solo lo que no lo trae se lee del producto. `const packOf = useProductPacks(notice.lines, 'dispatch')`.

## Precio por paquete en la oferta (2026-12-30, `features/warehouse`)
- Reglas puras en `offerPackRules.ts` (espejo de `PackPriceRules` del servidor, en enteros para que el centavo cuadre). `packDiscount(qty, unitPrice, packQty, packPrice)` da el descuento del renglón del pedido; `setPackPrice` / `setPackPercent` / `relinkPack` amarran precio ↔ %; `offerPackProblem` dice qué falta y en qué casilla.
- `<OfferPackFields idPrefix value unitPrice onChange errors? sku? />` (`OfferPackFields.tsx`): las casillas con el texto del resultado; `sku` las nombra cuando hay varias en pantalla. `OfferPackToggle` las abre en un alta (`null` = suelto), `OfferPackCell` y `OfferPackModal` son la columna y la ventana del renglón. Un kit no lleva paquete.
- `useOfferPackCheck()` (`offerPackText.ts`) da el error de su casilla en el idioma activo; `packServerErrors(errors, index?)` reparte los 400 del servidor (`items[i].packPrice`).
  ```tsx
  const [pack, setPack] = useState<OfferPackDraft | null>(null)
  <OfferPackToggle value={pack} onChange={setPack} />
  {pack && <OfferPackFields idPrefix="x" value={pack} unitPrice={parsePrice(price)} onChange={setPack} />}
  ```

## La orden de otro vendedor y la firma con contraseña (2026-12-30, `features/sales/editSignature`, `features/system`)
Una orden de otro vendedor (`isOtherSellersOrder`) solo la cambia quien tiene `sales.editothers` (`canEditOthers`) y firmándola con SU contraseña (vale unos minutos, esa orden, esa persona). El servidor manda (403 `edit_signature_required` / `sales_edit_others_forbidden`); la web lo pide antes y repite la acción si la firma venció. Es el mismo patrón de `aal2_required`, pero por orden.

| Pieza | Firma | Uso |
|---|---|---|
| `EditSignatureProvider` | `{ children }` | envuelve la pantalla (Órdenes de venta y pedido guiado); pinta la ventana de la firma (contraseña con `PasswordBox`; código solo si `submit-auth` dice `requiresMfaCode` o el servidor lo exige) |
| `useEditSignature()` | `{ ensure(order): Promise<boolean>, signedUntil(id) }` | `if (!(await sign.ensure(order))) return` antes de abrir o guardar una edición; la orden propia o ya firmada pasa sin preguntar |
| `signedEdit(orderPublicId, call)` | `Promise<T>` | **toda escritura nueva de una orden de venta la lleva**: ante 403 `edit_signature_required` abre la firma y repite la llamada una vez; al cancelar sale el error del servidor |
| `OtherSellerNotice` | `{ order }` | el aviso: de quién es y «Firmar», hasta cuándo vale la firma, o que solo se puede ver; nada si es suya |
| `editAccess(order)` | `'OWN' \| 'BLOCKED' \| 'SIGN'` | esconder las acciones de edición (`BLOCKED`) |
| `useDrawnSignature(saved)` (`wizard/`) | `{ strokes, draw, hasSaved, present, busy, sync(id, name), reset }` | la firma DIBUJADA del cliente (`SignaturePad`), igual en el pedido guiado y en el formulario clásico (ahí solo si el cliente la exige) |
| `UserSalesPhonesSection` (`features/system`) | `{ userId }` | ficha del usuario: «Teléfonos que firman pedidos» con Quitar (`admin.users`, módulo SALES_ORDERS) |

```tsx
const sign = useEditSignature()
<OtherSellerNotice order={order} />
<button onClick={() => void sign.ensure(order).then((yes) => yes && setOpen(true))}>…</button>
mutationFn: (v) => signedEdit(v.id, () => unwrap(api.POST('/api/v1/sales-orders/{publicId}/cancel', …)))
```
