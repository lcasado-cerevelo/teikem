# Prueba una llave de Brevo SIN guardarla en ningún lado: la pide con la entrada oculta, pregunta a Brevo (solo lectura) de qué cuenta es y qué remitentes tiene verificados.
# Sirve para saber, antes de ponerla en la configuración, si la llave es de la cuenta correcta (p. ej. «Advance Logistics»), si la IP de esta máquina está autorizada y si el remitente existe.
#   Uso:  powershell -ExecutionPolicy Bypass -File scripts\probar-brevo.ps1
param(
    [string]$Remitente = 'no-reply@advancelogisticspr.com',   # el que usa Brevo:FromEmail
    [string]$LlavePrueba = ''                                  # solo para probar el propio script
)
$ErrorActionPreference = 'Stop'

if ($LlavePrueba) { $llave = $LlavePrueba }
else {
    $segura = Read-Host 'Pegue la llave de Brevo (no se ve al pegar) y pulse Enter' -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($segura)
    try { $llave = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}
$llave = $llave.Trim()
if ($llave.Length -lt 30) { Write-Host 'Eso no parece una llave de Brevo.'; exit 1 }

function Preguntar($ruta) {
    try { return Invoke-RestMethod -Uri "https://api.brevo.com/v3/$ruta" -Headers @{ 'api-key' = $llave; 'accept' = 'application/json' } -TimeoutSec 20 }
    catch {
        $cuerpo = ''
        try { $r = New-Object IO.StreamReader($_.Exception.Response.GetResponseStream()); $cuerpo = $r.ReadToEnd() } catch {}
        $mensaje = $cuerpo
        try { $mensaje = (ConvertFrom-Json $cuerpo).message } catch {}
        if (-not $mensaje) { $mensaje = $_.Exception.Message }
        $script:ultimoError = $mensaje
        Write-Host "Brevo respondió con error en /$ruta : $mensaje"
        return $null
    }
}

$cuenta = Preguntar 'account'
if (-not $cuenta) {
    if ("$script:ultimoError" -match 'IP address|unrecognised|authorised') { Write-Host 'La llave NO sirve desde esta máquina: la IP no está autorizada en la cuenta dueña de la llave (Brevo > Security > Authorised IPs de ESA cuenta).'; exit 1 }
    if ("$script:ultimoError" -match '401|Unauthorized|invalid|Key not found') { Write-Host 'La llave es inválida o no tiene permiso de lectura de la cuenta. Si la creó solo con «Transactional email: All», puede ser solo ese permiso: la prueba definitiva es enviar una invitación o un correo de prueba.'; exit 2 }
    Write-Host 'No se pudo comprobar la llave.'; exit 1
}
Write-Host ("Cuenta: {0} ({1})" -f $cuenta.companyName, $cuenta.email)
$remitentes = Preguntar 'senders'
if ($remitentes) {
    Write-Host 'Remitentes:'
    foreach ($s in $remitentes.senders) { Write-Host ("  {0}  {1}" -f $s.email, $(if ($s.active) { 'ACTIVO' } else { 'NO activo' })) }
    $ok = $remitentes.senders | Where-Object { $_.email -ieq $Remitente -and $_.active }
    if ($ok) { Write-Host "El remitente $Remitente está verificado: sirve para Brevo:FromEmail." }
    else { Write-Host "OJO: $Remitente NO aparece como remitente activo. Use uno de la lista en Brevo:FromEmail o verifíquelo en Brevo (Remitentes, dominios e IP)." }
}
Write-Host 'No se guardó nada.'
