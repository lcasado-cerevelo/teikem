<#
  Construye el APK de producción (firmado con la llave propia) de la app del almacén, listo para instalar en los aparatos.
    - Variante 'production': solo HTTPS (sin tráfico sin cifrar) y nombre "Teikem Almacén".
    - La dirección del servidor viene escrita de fábrica (se puede cambiar al registrar el aparato).
    - Firma con %USERPROFILE%\.teikem\teikem-release.jks. Si no existe, la crea (usted escribe la contraseña).
      ¡GUARDE COPIA de ese archivo y de su contraseña! Sin ellos no se pueden publicar actualizaciones de la misma app.
  Al terminar, devuelve la carpeta android\ a la variante de desarrollo (para seguir usando el emulador con HTTP).
  Uso:   powershell -ExecutionPolicy Bypass -File "F:\Visual Studio 2022\Projects\teikem\scripts\construir-apk.ps1"
  ACTUALIZAR SIN DESINSTALAR: este mismo script sirve. Cada compilación sube sola el «código de versión» (se recuerda en
  %USERPROFILE%\.teikem\apk-versioncode.txt; el primero que sale es el 2, porque los aparatos instalados traen el 1) y firma con la MISMA llave, que
  es lo que Android exige para instalar encima y conservar la configuración del aparato (servidor, registro, PIN y datos). Instale el APK nuevo
  con  scripts\actualizar-aparatos.ps1  (aparatos conectados por USB) o copiándolo al aparato y abriéndolo. NUNCA desinstale antes.
  VERSIÓN Y CÓDIGO (2026-10-11):
    -Version <x.y.z>     nombre de la versión que muestra la app (p. ej. 1.1.0) y lleva el nombre del APK. Sin él, la de package.json.
    -CodigoVersion <n>   fuerza el código de versión. Sin él, es el último que compiló + 1. Si es menor o igual al último, el script se detiene
                         (Android no dejaría instalar encima) salvo que agregue -PermitirBajar.
    -VerCodigo           SOLO muestra la versión y el código que usaría (y cuál fue el último); no compila, no pide contraseña y no toca nada.
  Ejemplos:
    construir-apk.ps1 -VerCodigo                                   (ver qué saldría)
    construir-apk.ps1                                              (versión de package.json y código = último + 1)
    construir-apk.ps1 -Version 1.1.0                               (cambia el nombre de la versión; el código sube solo)
    construir-apk.ps1 -Version 1.1.0 -CodigoVersion 12             (fuerza también el código)
  Otras opciones: -ApiUrl <https://...>  -Salida <carpeta>  -SinRestaurar (deja android\ en producción)
  STAGING (2026-10-12): con  -Staging  construye la app del ambiente de pruebas: paquete com.teikem.almacen.staging (se instala AL LADO de la de
    producción en el mismo aparato), nombre «Teikem Almacén STAGING», icono morado con cinta STAGING, y el servidor de fábrica
    https://teikem.isaxpr.com (cámbielo con -ApiUrl). Lleva su propio contador de código de versión (%USERPROFILE%\.teikem\apk-versioncode-staging.txt)
    y se llama TeikemStaging-<versión>-c<código>.apk. Firma con la misma llave. Ejemplo:  construir-apk.ps1 -Staging
  TEST (2026-10-19): con  -Test  construye la app del ambiente de TEST (lo que hay en master): paquete com.teikem.almacen.test (se instala al lado de
    producción y de staging), nombre «Teikem Almacén TEST», icono verde con cinta TEST, servidor de fábrica https://test.advancelogisticspr.com.
    Contador propio (%USERPROFILE%\.teikem\apk-versioncode-test.txt); sale como TeikemTest-<versión>-c<código>.apk.
  APP DEL CLIENTE (2026-10-19): con  -App cliente  construye el APK del portal del cliente (app-cliente) en vez del de almacén, con las mismas
    variantes: producción (com.teikem.cliente, TeikemClientes-*.apk), -Staging (.staging) o -Test (.test, TeikemClientesTest-*.apk). Misma llave de
    firma; contadores propios (apk-versioncode-cliente[-staging|-test].txt). Ejemplo:  construir-apk.ps1 -App cliente -Test
  APP MÓVIL (2026-10-26): con  -App movil  construye el APK de la app móvil del personal y los choferes (app-movil): sin -Test es la de producción (Advance App,
    com.advancelogisticspr.app, TeikemMovil-*.apk, servidor https://teikem.advancelogisticspr.com) y con -Test la de TEST (Advance App TEST, com.advancelogisticspr.app.test,
    se instala al lado, TeikemMovilTest-*.apk, servidor https://test.advancelogisticspr.com). No tiene variante staging. Misma llave de firma; contadores propios
    (apk-versioncode-movil[-test].txt). Ejemplo:  construir-apk.ps1 -App movil -Test
#>
param(
    [string]$ApiUrl = 'https://teikem.advancelogisticspr.com',
    [string]$Salida = 'F:\Download\TeikemApp',
    [switch]$SinRestaurar,
    [int]$CodigoVersion = 0,
    [string]$Version = '',
    [switch]$VerCodigo,
    [switch]$PermitirBajar,
    [switch]$Staging,
    [switch]$Test,
    [switch]$SoloProbarClave,   # solo comprueba que la contraseña abra la llave de firma (no compila nada)
    [ValidateSet('almacen', 'cliente', 'movil')][string]$App = 'almacen'
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$cliente = ($App -eq 'cliente')
$movil = ($App -eq 'movil')
$carpetaApp = Join-Path $repo $(if ($cliente) { 'app-cliente' } elseif ($movil) { 'app-movil' } else { 'app-almacen' })
function Paso([string]$m) { Write-Host ''; Write-Host "== $m" -ForegroundColor Cyan }
function Fallar([string]$m) { Write-Host ''; Write-Host $m -ForegroundColor Red; exit 1 }

if ($Staging -and $Test) { Fallar 'Use -Staging o -Test, no los dos.' }
if ($movil -and $Staging) { Fallar 'La app móvil no tiene variante staging: use -Test (o nada, para producción).' }
if ($Staging -and -not $PSBoundParameters.ContainsKey('ApiUrl')) { $ApiUrl = 'https://teikem.isaxpr.com' }
if ($Test -and -not $PSBoundParameters.ContainsKey('ApiUrl')) { $ApiUrl = 'https://test.advancelogisticspr.com' }
# Nombre de la variante (APP_VARIANT de app.config.ts), sufijo del contador y prefijo del archivo .apk
$variante = if ($movil) { $(if ($Test) { 'advance-test' } else { 'advance' }) } elseif ($Staging) { 'staging' } elseif ($Test) { 'test' } else { 'production' }
$sufijoContador = ($(if ($cliente) { '-cliente' } elseif ($movil) { '-movil' } else { '' }) + $(if ($Staging) { '-staging' } elseif ($Test) { '-test' } else { '' }))
$prefijoApk = if ($movil) { $(if ($Test) { 'TeikemMovilTest' } else { 'TeikemMovil' }) } elseif ($cliente) { $(if ($Staging) { 'TeikemClientesStaging' } elseif ($Test) { 'TeikemClientesTest' } else { 'TeikemClientes' }) }
              else { $(if ($Staging) { 'TeikemStaging' } elseif ($Test) { 'TeikemTest' } else { 'TeikemAlmacen' }) }
if ($ApiUrl -notmatch '^https://') { Fallar 'La dirección del servidor debe empezar con https:// (la app de producción no admite HTTP sin cifrar).' }

# --- Versión y código de versión (siempre mayor que el anterior: si no, Android no deja instalar encima) ---
$dirLlave = Join-Path $env:USERPROFILE '.teikem'
$archivoCodigo = Join-Path $dirLlave "apk-versioncode$sufijoContador.txt"
$anterior = 1   # los aparatos ya instalados traen el código 1
$hayArchivo = Test-Path $archivoCodigo
if ($hayArchivo) { $leido = 0; if ([int]::TryParse((Get-Content $archivoCodigo -Raw).Trim(), [ref]$leido) -and $leido -ge 1) { $anterior = $leido } }
if ($CodigoVersion -le 0) {
    $CodigoVersion = $anterior + 1
} elseif ($CodigoVersion -le $anterior -and -not $PermitirBajar) {
    Fallar "El código de versión $CodigoVersion no es mayor que el último que compiló ($anterior): Android no dejaría instalar este APK encima del anterior. Use uno mayor (o quite -CodigoVersion para que suba solo). Si de verdad lo quiere igual o menor, agregue -PermitirBajar."
}
if (-not $Version) { $Version = (Get-Content (Join-Path $carpetaApp 'package.json') -Raw | ConvertFrom-Json).version }
# la app móvil del personal lleva su versión en app.config.ts (la de package.json es la de la plantilla de Expo)
if ($movil -and -not $PSBoundParameters.ContainsKey('Version')) { $mv = [regex]::Match((Get-Content (Join-Path $carpetaApp 'app.config.ts') -Raw), "version: process[^']*'([0-9]+[.][0-9]+[.][0-9]+)'"); if ($mv.Success) { $Version = $mv.Groups[1].Value } }
if ($Version -notmatch '^\d+\.\d+\.\d+$') { Fallar "La versión debe verse como 1.2.3 (tres números separados por puntos); recibí '$Version'." }
Write-Host "Versión de este APK:           $Version" -ForegroundColor Cyan
Write-Host "Código de versión de este APK: $CodigoVersion (el último que compiló fue el $anterior; tiene que ser mayor que el de los aparatos; no lo baje)" -ForegroundColor Cyan
if (-not $hayArchivo) { Write-Host "Aviso: no encontré $archivoCodigo; se asume que el último fue el 1. Si en esta computadora (o con este usuario) ya hizo APK con códigos mayores, use -CodigoVersion <n>." -ForegroundColor Yellow }
if ($VerCodigo) {
    Write-Host ''
    Write-Host "Solo revisión (-VerCodigo): no se compiló nada ni se cambió nada. El archivo del último código es: $archivoCodigo" -ForegroundColor Green
    exit 0
}

# --- Herramientas de Android ---
Paso 'Revisando Android SDK y Java'
if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
if (-not (Test-Path $env:ANDROID_HOME)) { Fallar "No encuentro el Android SDK en $env:ANDROID_HOME. Instálelo con Android Studio." }
$jbr = 'C:\Program Files\Android\Android Studio\jbr'
if (-not $env:JAVA_HOME -and (Test-Path $jbr)) { $env:JAVA_HOME = $jbr }
if (-not $env:JAVA_HOME) { Fallar 'Falta JAVA_HOME (use el JDK de Android Studio: C:\Program Files\Android\Android Studio\jbr).' }
$keytool = Join-Path $env:JAVA_HOME 'bin\keytool.exe'
if (-not (Test-Path $keytool)) { Fallar "No encuentro keytool en $keytool." }
Write-Host "ANDROID_HOME = $env:ANDROID_HOME"; Write-Host "JAVA_HOME    = $env:JAVA_HOME"

# --- Llave de firma ---
$llave = Join-Path $dirLlave 'teikem-release.jks'
$alias = 'teikem'
if (-not (Test-Path $llave)) {
    Paso 'Creando la llave de firma (una sola vez)'
    New-Item -ItemType Directory -Force $dirLlave | Out-Null
    Write-Host 'Va a pedirle una contraseña (escríbala dos veces; si pregunta por la contraseña de la llave, pulse Enter para usar la misma).' -ForegroundColor Yellow
    Write-Host 'Guarde esa contraseña y una copia del archivo:' -ForegroundColor Yellow
    Write-Host "  $llave" -ForegroundColor Yellow
    & $keytool -genkeypair -v -keystore $llave -alias $alias -keyalg RSA -keysize 2048 -validity 10000 -dname 'CN=Teikem Almacen, O=Advance Logistics, C=PR'
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $llave)) { Fallar 'No se creó la llave.' }
}
# construir-apks-test.ps1 pide la contraseña UNA vez y la pasa a los tres procesos por esta variable (solo vive en esa sesión y se borra al final).
if ($env:TEIKEM_FIRMA_CLAVE_LOTE) { $clave = $env:TEIKEM_FIRMA_CLAVE_LOTE }
else {
    $seguro = Read-Host 'Contraseña de la llave de firma' -AsSecureString
    $clave = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($seguro))
}
# Comprueba la contraseña ANTES de compilar: si no abre la llave, Gradle lo descubre al final de la compilación (4 minutos después, ya firmando).
# Abre la llave en un archivo temporal (valida la contraseña del almacén y la de la llave). La contraseña nunca se muestra ni se guarda.
function Probar-Clave([string]$archivo, [string]$k) {
    $tmp = Join-Path $env:TEMP ('clave-prueba-' + [guid]::NewGuid().ToString('N') + '.p12')
    $antes = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    try {
        & $keytool -importkeystore -srckeystore $archivo -srcalias $alias -srcstorepass $k -srckeypass $k -destkeystore $tmp -deststoretype PKCS12 -deststorepass 'prueba-temporal' -destkeypass 'prueba-temporal' -noprompt *> $null
        return ($LASTEXITCODE -eq 0)
    } finally { $ErrorActionPreference = $antes; Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
}
$intentosClave = 1
while (-not (Probar-Clave $llave $clave)) {
    $vieja = Get-ChildItem $dirLlave -Filter 'teikem-release.OLD*.jks' -ErrorAction SilentlyContinue | Where-Object { Probar-Clave $_.FullName $clave } | Select-Object -First 1
    $msg = "La contraseña NO abre la llave de firma $llave (alias $alias)."
    if ($vieja) { $msg += " Esa contraseña sí abre la llave ANTERIOR ($($vieja.Name)), que no es la que firma los APK actuales." }
    if ($env:TEIKEM_FIRMA_CLAVE_LOTE -or $intentosClave -ge 3) { Fallar $msg }
    Write-Host $msg -ForegroundColor Yellow
    $intentosClave++
    $seguro = Read-Host 'Contraseña de la llave de firma (otra vez)' -AsSecureString
    $clave = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($seguro))
}
Write-Host 'La contraseña abre la llave de firma.' -ForegroundColor Green
if ($SoloProbarClave) { exit 0 }
$env:TEIKEM_RELEASE_KEYSTORE = $llave
$env:TEIKEM_RELEASE_KEYSTORE_PASSWORD = $clave
$env:TEIKEM_RELEASE_KEY_ALIAS = $alias
$env:TEIKEM_RELEASE_KEY_PASSWORD = $clave

# --- Versión y código (calculados arriba) para la compilación ---
$env:TEIKEM_VERSION_CODE = "$CodigoVersion"
$env:TEIKEM_APP_VERSION = $Version
# Sello de esta compilación (fecha y commit): Inicio de la app lo muestra al pie para saber qué APK tiene cada aparato
$commit = (& git -C $repo rev-parse --short HEAD 2>$null)
$env:TEIKEM_BUILD_STAMP = "$(Get-Date -Format 'yyyy-MM-dd HH:mm') $commit"

# --- Compilar ---
Set-Location $carpetaApp
# Instala si no hay node_modules O si package-lock.json cambió después de la última instalación (p. ej. un git pull que agregó una dependencia nueva).
$hayModulos = Test-Path 'node_modules'
$lockMasNuevo = $hayModulos -and (((Test-Path 'package-lock.json') -and ((Get-Item 'package-lock.json').LastWriteTime -gt (Get-Item 'node_modules').LastWriteTime)) -or ((Get-Item 'package.json').LastWriteTime -gt (Get-Item 'node_modules').LastWriteTime))   # el package-lock.json de app-movil no se versiona: un git pull que agrega una dependencia solo cambia package.json
if (-not $hayModulos -or $lockMasNuevo) { Paso 'Instalando dependencias'; npm ci --legacy-peer-deps; if ($LASTEXITCODE -ne 0) { Write-Host 'npm ci no pudo (el lock no coincide con esta máquina); se intenta con npm install.' -ForegroundColor Yellow; npm install --legacy-peer-deps; if ($LASTEXITCODE -ne 0) { Fallar 'npm install falló.' } } }
$env:APP_VARIANT = $variante
$env:EXPO_PUBLIC_API_URL = $ApiUrl
$env:TEIKEM_API_URL = $ApiUrl   # la app del cliente también la lee de extra.apiUrl
if ($movil) { $env:EXPO_PUBLIC_BASE_URL = ($ApiUrl.TrimEnd('/') + '/api/') }   # la app móvil lee la dirección del API (con /api/) de esta variable; la del entorno manda sobre su .env
$env:CI = '1'
Paso "Generando el proyecto Android (variante $env:APP_VARIANT)"
npx expo prebuild --platform android --clean
if ($LASTEXITCODE -ne 0) { Fallar 'expo prebuild falló.' }

Paso 'Compilando el APK (la primera vez tarda varios minutos)'
# Esta computadora (Intel i9-14900K) ha reportado errores de hardware del procesador (WHEA «Processor Core»: paridad interna y TLB) y con
# la carga completa de la compilación se le cierran Java (Gradle) y clang (código 0xC0000005) al azar, aunque el código esté bien.
# Para no cargarla de más: sin tareas en paralelo, pocos hilos, solo las arquitecturas de los aparatos (el Zebra es ARM; x86 es de
# emuladores y duplica la compilación nativa) y hasta 3 intentos (Gradle retoma lo ya compilado). Si Java se cae, guarda su hs_err*.log
# en la carpeta de salida (antes se perdía al restaurar android\).
$gradleArgs = @('assembleRelease', '--no-parallel', '-Dorg.gradle.workers.max=4', '-PreactNativeArchitectures=armeabi-v7a,arm64-v8a')
Push-Location android
$ok = $false
for ($intento = 1; $intento -le 3 -and -not $ok; $intento++) {
    if ($intento -gt 1) {
        Write-Host ''
        Write-Host "Reintento $intento de 3 (Gradle sigue desde lo ya compilado)..." -ForegroundColor Yellow
        & .\gradlew.bat --stop | Out-Null
    }
    & .\gradlew.bat @gradleArgs
    $ok = ($LASTEXITCODE -eq 0)
    if (-not $ok) {
        $caidas = Get-ChildItem . -Filter 'hs_err_pid*.log' -ErrorAction SilentlyContinue
        if ($caidas) {
            New-Item -ItemType Directory -Force $Salida | Out-Null
            $caidas | ForEach-Object { Copy-Item $_.FullName (Join-Path $Salida $_.Name) -Force; Write-Host "Registro de la caída de Java guardado en $(Join-Path $Salida $_.Name)" -ForegroundColor Yellow }
        }
    }
}
Pop-Location

$apkOrigen = Join-Path $carpetaApp 'android\app\build\outputs\apk\release\app-release.apk'
if ($ok -and (Test-Path $apkOrigen)) {
    New-Item -ItemType Directory -Force $Salida | Out-Null
    New-Item -ItemType Directory -Force $dirLlave | Out-Null
    $apk = Join-Path $Salida ("$prefijoApk-$Version-c$CodigoVersion.apk")
    Set-Content -Path $archivoCodigo -Value "$CodigoVersion" -Encoding ASCII   # solo si compiló: el próximo APK sube de aquí
    Copy-Item $apkOrigen $apk -Force
    $firmador = Get-ChildItem (Join-Path $env:ANDROID_HOME 'build-tools') -Recurse -Filter apksigner.bat -ErrorAction SilentlyContinue | Sort-Object FullName | Select-Object -Last 1
    if ($firmador) {
        Paso 'Verificando la firma'
        & $firmador.FullName verify --print-certs $apk
    }
    Write-Host ''
    Write-Host "APK listo: $apk" -ForegroundColor Green
    Write-Host "Servidor de fábrica: $ApiUrl" -ForegroundColor Green
} else {
    Write-Host 'La compilación falló; revise los mensajes de Gradle arriba.' -ForegroundColor Red
}

# --- Volver a la variante de desarrollo ---
if (-not $SinRestaurar) {
    Paso 'Devolviendo android\ a la variante de desarrollo (emulador con HTTP)'
    Remove-Item Env:APP_VARIANT -ErrorAction SilentlyContinue
    Remove-Item Env:TEIKEM_VERSION_CODE -ErrorAction SilentlyContinue
    Remove-Item Env:TEIKEM_APP_VERSION -ErrorAction SilentlyContinue
    Remove-Item Env:TEIKEM_BUILD_STAMP -ErrorAction SilentlyContinue
    Remove-Item Env:EXPO_PUBLIC_API_URL -ErrorAction SilentlyContinue
    Remove-Item Env:TEIKEM_API_URL -ErrorAction SilentlyContinue
    Remove-Item Env:EXPO_PUBLIC_BASE_URL -ErrorAction SilentlyContinue
    npx expo prebuild --platform android --clean
}
Remove-Item Env:TEIKEM_RELEASE_KEYSTORE_PASSWORD, Env:TEIKEM_RELEASE_KEY_PASSWORD -ErrorAction SilentlyContinue
if (-not $ok) { exit 1 }
Write-Host ''
$opciones = $(if ($cliente) { ' -App cliente' } elseif ($movil) { ' -App movil' }) + $(if ($Staging) { ' -Staging' } elseif ($Test) { ' -Test' })
Write-Host "Para ACTUALIZAR los aparatos (sin desinstalar, conservan su configuración): scripts\actualizar-aparatos.ps1$opciones  o copie el APK al aparato y ábralo (diga «Actualizar»/«Instalar»)."
