# Pone la llave de Google (Geocoding API) en la configuración LOCAL de esta máquina de desarrollo: src\Teikem.Api\appsettings.Development.local.json (no se sube al repositorio).
# No usa variables de entorno (por eso no se cuelga) y pide la llave con la entrada oculta: no queda en el historial ni en la pantalla.
#   Uso:  powershell -ExecutionPolicy Bypass -File scripts\poner-llave-google.ps1            (tope de prueba: 300 consultas al mes)
#         powershell -ExecutionPolicy Bypass -File scripts\poner-llave-google.ps1 -Tope 9000
param(
    [int]$Tope = 300,
    [string]$Ruta = (Join-Path $PSScriptRoot '..\src\Teikem.Api\appsettings.Development.local.json'),
    [string]$LlavePrueba = ''   # solo para las pruebas del propio script; en uso normal se deja vacío y se pide oculta
)

$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $Ruta)) { Write-Host "No existe $Ruta"; exit 1 }

if ($LlavePrueba) { $llave = $LlavePrueba }
else {
    $segura = Read-Host 'Pegue la llave de Google (no se ve al pegar) y pulse Enter' -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($segura)
    try { $llave = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}
$llave = $llave.Trim()
if (-not $llave.StartsWith('AIza') -or $llave.Length -lt 30) { Write-Host 'Eso no parece una llave de Google (empieza con AIza). No se cambió nada.'; exit 1 }

$json = Get-Content -Raw -Encoding UTF8 -LiteralPath $Ruta | ConvertFrom-Json
if (-not $json.GoogleMaps) { $json | Add-Member -NotePropertyName GoogleMaps -NotePropertyValue ([pscustomobject]@{}) }
$json.GoogleMaps | Add-Member -NotePropertyName Enabled -NotePropertyValue $true -Force
$json.GoogleMaps | Add-Member -NotePropertyName ApiKey -NotePropertyValue $llave -Force
$json.GoogleMaps | Add-Member -NotePropertyName MonthlyCap -NotePropertyValue $Tope -Force
$texto = $json | ConvertTo-Json -Depth 10
[IO.File]::WriteAllText($Ruta, $texto, (New-Object Text.UTF8Encoding($false)))

Write-Host "Listo. GoogleMaps quedó activado en $Ruta (llave de $($llave.Length) caracteres, tope $Tope al mes)."
Write-Host 'Reinicie el API para que la lea.'
