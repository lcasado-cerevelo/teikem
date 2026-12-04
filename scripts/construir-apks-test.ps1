<#
  Construye, uno tras otro, los TRES APK de TEST (Almacén TEST, Clientes TEST y Advance App TEST) pidiendo la contraseña de la llave de firma UNA sola vez.
  Cada uno es lo mismo que correr  construir-apk.ps1 -Test / -App cliente -Test / -App movil -Test  (versión y código suben solos).
  Uso:  powershell -ExecutionPolicy Bypass -File "F:\Visual Studio 2022\Projects\teikem\scripts\construir-apks-test.ps1"
  Los APK quedan en F:\Download\TeikemApp. Cópielos al servidor a C:\inetpub\teikem-test\wwwroot\descargas\apk\ (no hace falta reinstalar el sitio).
  La contraseña solo vive en esta sesión (variable TEIKEM_FIRMA_CLAVE_LOTE) y se borra al terminar; no se escribe en ningún archivo.
#>
$ErrorActionPreference = 'Stop'
$aqui = $PSScriptRoot
$seguro = Read-Host 'Contraseña de la llave de firma (se pide una sola vez para los tres APK)' -AsSecureString
$env:TEIKEM_FIRMA_CLAVE_LOTE = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($seguro))
# Antes de compilar nada (cada APK tarda minutos), comprueba que la contraseña abra la llave; si no, la vuelve a pedir (hasta 3 veces).
for ($i = 1; ; $i++) {
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $aqui 'construir-apk.ps1') -Test -SoloProbarClave
    if ($LASTEXITCODE -eq 0) { break }
    if ($i -ge 3) { Remove-Item Env:TEIKEM_FIRMA_CLAVE_LOTE -ErrorAction SilentlyContinue; throw 'La contraseña no abrió la llave de firma en tres intentos. No se compiló nada.' }
    $seguro = Read-Host 'Contraseña de la llave de firma (otra vez)' -AsSecureString
    $env:TEIKEM_FIRMA_CLAVE_LOTE = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($seguro))
}
try {
    foreach ($app in @(@(), @('-App', 'cliente'), @('-App', 'movil'))) {
        $nombre = if ($app.Count -eq 0) { 'almacén' } else { $app[1] }
        Write-Host ''; Write-Host "##### APK de TEST: $nombre" -ForegroundColor Cyan
        & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $aqui 'construir-apk.ps1') @app -Test
        if ($LASTEXITCODE -ne 0) { throw "El APK de $nombre falló (código $LASTEXITCODE). Se detiene aquí; lea el mensaje de arriba." }
    }
}
finally { Remove-Item Env:TEIKEM_FIRMA_CLAVE_LOTE -ErrorAction SilentlyContinue }
Write-Host ''; Write-Host 'Listo. Los tres APK están en F:\Download\TeikemApp.' -ForegroundColor Green
Get-ChildItem 'F:\Download\TeikemApp' -Filter '*Test*.apk' | Sort-Object LastWriteTime -Descending | Select-Object -First 6 | ForEach-Object { '  ' + $_.Name + '  (' + [math]::Round($_.Length / 1MB, 1) + ' MB)' }
