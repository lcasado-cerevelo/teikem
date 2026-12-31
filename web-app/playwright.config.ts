import { defineConfig, devices } from '@playwright/test'

const WEB_URL = process.env.WEB_URL ?? 'http://localhost:5173'
// Las escenas de video (e2e/video/**) se graban aparte con e2e/video.config.ts contra la base de video: nunca corren dentro del recorrido.
const VIDEO = /[\\/]e2e[\\/]video[\\/]/

// Recorre la aplicación real contra el API real (http://localhost:5000, ya levantado con db-init hecho), igual que scripts/smoke.sh.
export default defineConfig({
  testDir: './e2e',
  // se niega a correr si el API tiene el correo real (Brevo) configurado: ver e2e/globalSetup.ts
  globalSetup: './e2e/globalSetup.ts',
  timeout: 60_000,
  // la primera carga en frío del Pulso (varias consultas del API a la vez con 4 workers) pasa a veces de los 5 s por defecto
  expect: { timeout: 15_000 },
  // En GitHub cada recorrido que falla se vuelve a correr una vez: si pasa a la segunda queda como «flaky» (inestable) en el
  // resumen en vez de tumbar la corrida y dejar sin correr los proyectos dependientes. Los «flaky» se revisan igual.
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: WEB_URL,
    // Todo navegador del recorrido arranca con el idioma ELEGIDO en español (localStorage 'teikem.lang'), como una computadora donde la persona ya
    // lo escogió. Los recorridos comparten el usuario administrador y varios cambian el idioma con el selector, que lo guarda en el servidor
    // (PUT /api/v1/me/language): sin una elección local, un navegador nuevo toma esa preferencia y otro recorrido que corre a la vez entra en inglés
    // y no encuentra sus textos. El que prueba justo eso (navegador «sin localStorage») pide un contexto vacío: storageState { cookies: [], origins: [] }.
    storageState: { cookies: [], origins: [{ origin: new URL(WEB_URL).origin, localStorage: [{ name: 'teikem.lang', value: 'es' }] }] },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // entorno sin `playwright install` (contenedor de Claude Code): PW_CHROMIUM_PATH=/opt/pw-browsers/chromium
    ...(process.env.PW_CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH } } : {}),
  },
  webServer: process.env.WEB_URL ? undefined : {
    command: 'npm run dev -- --port 5173 --strictPort',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 60_000,
    // Vite lee web-app/.env.development (VITE_API_URL=https://localhost:5001, el perfil https de launchSettings): sin esto el
    // navegador del recorrido apunta a un puerto donde en el CI no hay nada ("No se pudo conectar con el servidor" en el login).
    // El recorrido habla con el mismo API que las pruebas por request (API_URL, :5000 por defecto).
    env: { VITE_API_URL: process.env.VITE_API_URL ?? process.env.API_URL ?? 'http://localhost:5000' },
  },
  projects: [
    { name: 'escritorio', testIgnore: [/(f8a|lote181-contabilidad|lote56-impuestos|lote60-ordenes-de-venta|lote228-pedido-vendedores|ivu-exencion-por-componente|lote248-documentos-ivu|lote259-quickbooks-ivu-componentes|lote244-cliente-y-orden|lote247-precios-especiales|lote249-aprobar-facturada|lote249-modificar-orden|lote16|loteF9-region|loteF11-marca|loteF12-conteo|loteF13-conteo-web|loteF14-codigos|productosPorPosicion|loteF16|loteF17|loteF18|loteF19-despacho-manual|loteFE2a-despacho)\.spec\.ts/, VIDEO], use: { ...devices['Desktop Chrome'] } },
    // Móvil al ancho mínimo que exige el kit (360 px), con el resto del perfil de Pixel 7 (táctil, isMobile).
    { name: 'movil', testIgnore: [/(lote181-contabilidad|lote56-impuestos|lote60-ordenes-de-venta|lote228-pedido-vendedores|ivu-exencion-por-componente|lote248-documentos-ivu|lote259-quickbooks-ivu-componentes|lote244-cliente-y-orden|lote247-precios-especiales|lote249-aprobar-facturada|lote249-modificar-orden|lote16|loteF9-region|loteF11-marca|loteF12-conteo|loteF13-conteo-web|loteF14-codigos|productosPorPosicion|loteF16|loteF17|loteF18|loteF19-despacho-manual|loteFE2a-despacho)\.spec\.ts/, VIDEO], use: { ...devices['Pixel 7'], viewport: { width: 360, height: 780 } } },
    // Lote 181 (contabilización de compras y de despachos): una corrida junta TODO lo propio por contabilizar del período, así que dos recorridos a la vez (escritorio y móvil) se quitarían las líneas:
    // corren en fila (escritorio y luego móvil), después de los demás. Siembran todo en un almacén nuevo.
    { name: 'escritorio-conta', testMatch: /lote181-contabilidad\.spec\.ts/, dependencies: ['escritorio', 'movil'], use: { ...devices['Desktop Chrome'] } },
    { name: 'movil-conta', testMatch: /lote181-contabilidad\.spec\.ts/, dependencies: ['escritorio', 'movil', 'escritorio-conta'], use: { ...devices['Pixel 7'], viewport: { width: 360, height: 780 } } },
    // Lote 56, 60, 228 (pedido de vendedores) y la exención temporal por componente: encienden el módulo de impuestos y dejan tasas para toda la compañía; los recorridos de facturación, cobros y notas de crédito
    // (73, 76, 78, 80, 96) esperan montos SIN impuesto, así que estos corren después de todos ellos.
    // Lo mismo los Lotes 244 (cliente y orden), 247, 248, 249 (los dos) y 259: ponen una tasa por omisión o necesitan el módulo de impuestos,
    // que al empezar está APAGADO (e2e/globalSetup.ts lo apaga: los humos que corren antes en el CI lo dejan encendido y con tasa por omisión).
    { name: 'escritorio-impuestos', testMatch: /(lote56-impuestos|lote60-ordenes-de-venta|lote228-pedido-vendedores|ivu-exencion-por-componente|lote248-documentos-ivu|lote259-quickbooks-ivu-componentes|lote244-cliente-y-orden|lote247-precios-especiales|lote249-aprobar-facturada|lote249-modificar-orden)\.spec\.ts/, dependencies: ['escritorio', 'movil'], use: { ...devices['Desktop Chrome'] } },
    { name: 'movil-impuestos', testMatch: /(lote56-impuestos|lote60-ordenes-de-venta|lote228-pedido-vendedores|ivu-exencion-por-componente|lote248-documentos-ivu|lote259-quickbooks-ivu-componentes|lote244-cliente-y-orden|lote247-precios-especiales|lote249-aprobar-facturada|lote249-modificar-orden)\.spec\.ts/, dependencies: ['escritorio', 'movil', 'escritorio-impuestos'], use: { ...devices['Pixel 7'], viewport: { width: 360, height: 780 } } },
    // El recorrido de escritorio de F8a reorganiza el Pulso personal del admin y el de toda la compañía (oculta el panel
    // Almacén unos segundos): corre después de los demás para no chocar con los recorridos que leen ese Pulso cuando hay
    // varios workers en paralelo.
    { name: 'escritorio-f8a', testMatch: /f8a\.spec\.ts/, dependencies: ['escritorio', 'movil'], use: { ...devices['Desktop Chrome'] } },
    // Lote 16: pasa ALM-01 a "Directo a posición" un rato (y lo devuelve): corre después de los demás para no chocar con los
    // recorridos que esperan tareas de acomodo en ALM-01.
    { name: 'escritorio-lote16', testMatch: /lote16\.spec\.ts/, dependencies: ['escritorio', 'movil'], use: { ...devices['Desktop Chrome'] } },
    { name: 'movil-lote16', testMatch: /lote16\.spec\.ts/, dependencies: ['escritorio', 'movil'], use: { ...devices['Pixel 7'], viewport: { width: 360, height: 780 } } },
    // Lote F12 (conteo por producto): siembra posiciones con movimientos en ALM-01 y conteos Contados; corre después de los demás para
    // que esos movimientos no entren en el "Conteo de lo cambiado" del Lote 14 (que crea un conteo por posición cambiada).
    { name: 'escritorio-f12', testMatch: /loteF12-conteo\.spec\.ts/, dependencies: ['escritorio', 'movil'], use: { ...devices['Desktop Chrome'] } },
    { name: 'movil-f12', testMatch: /loteF12-conteo\.spec\.ts/, dependencies: ['escritorio', 'movil'], use: { ...devices['Pixel 7'], viewport: { width: 360, height: 780 } } },
    // Lote F13 (crear un conteo por producto desde la web): crea posiciones con movimientos en ALM-01 y conteos abiertos; corre después
    // de los demás y de F12 para que esos movimientos no entren en el "Conteo de lo cambiado" del Lote 14 ni en la lista de F12.
    { name: 'escritorio-f13', testMatch: /loteF13-conteo-web\.spec\.ts/, dependencies: ['escritorio', 'movil', 'escritorio-f12', 'movil-f12'], use: { ...devices['Desktop Chrome'] } },
    { name: 'movil-f13', testMatch: /loteF13-conteo-web\.spec\.ts/, dependencies: ['escritorio', 'movil', 'escritorio-f12', 'movil-f12'], use: { ...devices['Pixel 7'], viewport: { width: 360, height: 780 } } },
    // Lote F14 (reportes de códigos de barras): siembra productos y posiciones propios y descarga los PDF; corre después de F13
    // (no deja movimientos ni conteos) y antes de F9, para que la región y los formatos de la compañía sean los de siempre.
    { name: 'escritorio-f14', testMatch: /loteF14-codigos\.spec\.ts/, dependencies: ['escritorio-f13', 'movil-f13'], use: { ...devices['Desktop Chrome'] } },
    { name: 'movil-f14', testMatch: /loteF14-codigos\.spec\.ts/, dependencies: ['escritorio-f13', 'movil-f13'], use: { ...devices['Pixel 7'], viewport: { width: 360, height: 780 } } },
    // Productos por posición: siembra posiciones y un producto propios en ALM-01 (ajuste);
    // corre después de F14 (y por eso de F12/F13: sus movimientos no entran en el "Conteo de lo cambiado" de otros
    // recorridos) y antes de F9, con la región y los formatos de siempre ("Impresa el …").
    { name: 'escritorio-pp', testMatch: /productosPorPosicion\.spec\.ts/, dependencies: ['escritorio-f14', 'movil-f14'], use: { ...devices['Desktop Chrome'] } },
    { name: 'movil-pp', testMatch: /productosPorPosicion\.spec\.ts/, dependencies: ['escritorio-f14', 'movil-f14'], use: { ...devices['Pixel 7'], viewport: { width: 360, height: 780 } } },
    // Lote F16 (etiquetas de posición): siembra posiciones vacías propias en ALM-01 (sin movimientos) y descarga los PDF;
    // corre después de Productos por posición y antes de F9.
    { name: 'escritorio-f16', testMatch: /loteF16\.spec\.ts/, dependencies: ['escritorio-pp', 'movil-pp'], use: { ...devices['Desktop Chrome'] } },
    { name: 'movil-f16', testMatch: /loteF16\.spec\.ts/, dependencies: ['escritorio-pp', 'movil-pp'], use: { ...devices['Pixel 7'], viewport: { width: 360, height: 780 } } },
    // Lote F17 (Rentas F-R1): siembra un cliente con su localidad y un producto con existencia en posiciones propias de ALM-01,
    // lo convierte a serie y crea, programa, despacha y extiende una renta (reserva y mueve esas series a EN-RENTA). Corre
    // después de F16 (sus movimientos no entran en el "Conteo de lo cambiado" de otros recorridos) y antes de F9, con la región
    // y los formatos de siempre (fechas "Vence en N días" en el día de Puerto Rico).
    { name: 'escritorio-f17', testMatch: /loteF17\.spec\.ts/, dependencies: ['escritorio-f16', 'movil-f16'], use: { ...devices['Desktop Chrome'] } },
    { name: 'movil-f17', testMatch: /loteF17\.spec\.ts/, dependencies: ['escritorio-f16', 'movil-f16'], use: { ...devices['Pixel 7'], viewport: { width: 360, height: 780 } } },
    // Lote F18 (Rentas F-R2): siembra un cliente, una localidad y un producto con serie en una posición propia de ALM-01 y una renta
    // (recogido a 30 días: no entra en "Necesita tu atención"); la despacha, registra una devolución con proceso, recorre el
    // proceso hasta Lista y da de baja una unidad (ajuste de salida). Corre después de F17 y antes de F9 (región y formatos de
    // siempre; sus movimientos no entran en el "Conteo de lo cambiado" de otros recorridos).
    { name: 'escritorio-f18', testMatch: /loteF18\.spec\.ts/, dependencies: ['escritorio-f17', 'movil-f17'], use: { ...devices['Desktop Chrome'] } },
    { name: 'movil-f18', testMatch: /loteF18\.spec\.ts/, dependencies: ['escritorio-f17', 'movil-f17'], use: { ...devices['Pixel 7'], viewport: { width: 360, height: 780 } } },
    // Lote F19 (Despacho manual): siembra un producto con 5 unidades en una posición propia de ALM-01, despacha 2 con motivo y nota,
    // comprueba el 409 por existencia y elimina el despacho (reversa). Corre después de F18 (sus movimientos no entran en el "Conteo
    // de lo cambiado" de otros recorridos) y antes de F9, con la región y los formatos de siempre.
    { name: 'escritorio-f19', testMatch: /loteF19-despacho-manual\.spec\.ts/, dependencies: ['escritorio-f18', 'movil-f18'], use: { ...devices['Desktop Chrome'] } },
    { name: 'movil-f19', testMatch: /loteF19-despacho-manual\.spec\.ts/, dependencies: ['escritorio-f18', 'movil-f18'], use: { ...devices['Pixel 7'], viewport: { width: 360, height: 780 } } },
    // Lote F-E2a (Sala de despacho): apaga y vuelve a encender la capacidad ASSIGN_TRIP de TODA la compañía mientras prueba el motivo «no elegible»;
    // si corre a la vez que otro recorrido que despacha (Monitoreo, Escaneo…), ese otro recibe «el estatus actual no permite la acción 'ASSIGN_TRIP'».
    // Por eso va aparte, después de los demás recorridos de escritorio y móvil.
    { name: 'escritorio-fe2a', testMatch: /loteFE2a-despacho\.spec\.ts/, dependencies: ['escritorio', 'movil'], use: { ...devices['Desktop Chrome'] } },
    { name: 'movil-fe2a', testMatch: /loteFE2a-despacho\.spec\.ts/, dependencies: ['escritorio', 'movil', 'escritorio-fe2a'], use: { ...devices['Pixel 7'], viewport: { width: 360, height: 780 } } },
    // Lote F9: cambia la región y los formatos de la compañía demo (y los restaura): al final de todo, solo, para no cambiarle
    // la hora o la fecha a otro recorrido a medio camino.
    {
      name: 'escritorio-f9',
      testMatch: /loteF9-region\.spec\.ts/,
      dependencies: ['escritorio-f8a', 'escritorio-lote16', 'movil-lote16', 'escritorio-f12', 'movil-f12', 'escritorio-f13', 'movil-f13', 'escritorio-f14', 'movil-f14', 'escritorio-pp', 'movil-pp', 'escritorio-f16', 'movil-f16', 'escritorio-f17', 'movil-f17', 'escritorio-f18', 'movil-f18', 'escritorio-f19', 'movil-f19'],
      use: { ...devices['Desktop Chrome'] },
    },
    // Lote F11: sube logos y un tema a la compañía demo (y los restaura): al final de todo, después de F9, para no repintar la marca
    // de otro recorrido a medio camino.
    {
      name: 'escritorio-f11',
      testMatch: /loteF11-marca\.spec\.ts/,
      dependencies: ['escritorio-f9'],
      use: { ...devices['Desktop Chrome'] },
    },
  ],
})
