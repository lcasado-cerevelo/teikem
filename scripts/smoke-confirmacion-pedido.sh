#!/usr/bin/env bash
# Prueba de humo de la confirmación del envío del pedido de venta (Lote 261) contra un API levantado: el ajuste de la compañía (salesSubmitReauthMode, 400 con el
# mensaje exacto si no es ALWAYS, WINDOW o TRUSTED_NETWORK), GET /sales-orders/submit-auth en cada modo (y 403 sin sales.create), ALWAYS (SESSION = 400), WINDOW
# (SESSION sin verificación = 403 aal2_required; contraseña equivocada = 400 en password; con la contraseña se envía y renueva la verificación; el siguiente con SESSION
# sin pedir nada), TRUSTED_NETWORK (SESSION = 400; desde 127.0.0.1, que nunca está en una red de confianza, como ALWAYS) y la bitácora de seguridad (REAUTH,
# stage sales_submit, método y modo). El MFA y la red de confianza de verdad los cubren las pruebas con SQL Server (Lote261SubmitConfirmationSqlTests).
# Cada mensaje de error se compara con el texto exacto (X-Lang: es).
# NUNCA contra Brevo ni correo real: se NIEGA a correr si el canal EMAIL está configurado y no es local (buzón). No verifica correos. Solo contra un API en
# Development, nunca contra TEST ni producción: crea datos con el sufijo $TS (roles, usuarios, cliente, almacén, producto, órdenes) y no los borra; al final deja la
# compañía en ALWAYS (el valor por omisión).
# Requiere: curl, jq. Uso: scripts/smoke-confirmacion-pedido.sh [base_url]   (API de pruebas: scripts/api-para-pruebas.ps1, con Auth__Onboarding__Enabled=false)
set -euo pipefail
BASE="${1:-http://localhost:5000}"
EMAIL="${TEIKEM_ADMIN_EMAIL:-teikem+admin@cerevelo.com}"
PASS="${TEIKEM_ADMIN_PASSWORD:-Teikem_Admin_2026!}"
TMPD=$(mktemp -d); trap 'rm -rf "$TMPD"' EXIT
step() { printf '\n\033[1;34m== %s\033[0m\n' "$*"; }
ok()   { printf '\033[1;32m   ok\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31m   FAIL\033[0m %s\n' "$*" >&2; exit 1; }
# req MÉTODO RUTA [CUERPO] [TOKEN]: el token de la cuarta posición manda sobre $TOKEN (la respuesta termina con una línea con el código HTTP).
req()  { local m=$1 p=$2 body=${3:-} tk=${4:-${TOKEN:-}}; local args=(-sS -X "$m" "$BASE$p" -H 'Accept: application/json' -H 'Content-Type: application/json' -H 'X-Lang: es')
  [[ -n "$tk" ]] && args+=(-H "Authorization: Bearer $tk")
  if [[ -n "$body" ]]; then local f; f=$(mktemp -p "$TMPD"); printf '%s' "$body" > "$f"; args+=(--data-binary "@$f"); fi
  curl "${args[@]}" -w '\n%{http_code}'; }
expect() { local code; code=$(echo "$2" | tail -n1); local body; body=$(echo "$2" | sed '$d'); [[ "$code" == "$1" ]] || fail "esperado HTTP $1, recibido $code: $body"; echo "$body"; }
# msg: el cuerpo de error trae exactamente ese texto (en title o en errors)
msg() { echo "$1" | jq -e --arg m "$2" 'tostring | contains($m)' >/dev/null || fail "mensaje esperado «$2»: $1"; }
SO=/api/v1/sales-orders
TS=$(date +%s)
MODE_INVALID="El modo de confirmación del envío debe ser ALWAYS, WINDOW o TRUSTED_NETWORK."
SESSION_NOT_ALLOWED="La compañía no permite confirmar el envío con la verificación de la sesión."

step "login"
TOKEN=$(expect 200 "$(req POST /api/v1/auth/login "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"deviceInfo\":\"smoke-confirmacion-pedido\"}")" | jq -r .tokens.accessToken); ok "token"
ME=$(expect 200 "$(req GET /api/v1/me)"); TID=$(echo "$ME" | jq -r .tenantId)
[[ "$TID" =~ ^[0-9]+$ ]] || fail "no se pudo leer la compañía en /me: $ME"; ok "compañía $TID"

step "guarda de correo: nunca contra Brevo"
CH=$(expect 200 "$(req GET /api/v1/notifications/channels)")
EMAIL_CONF=$(echo "$CH" | jq -r '[.[] | select(.channel=="EMAIL")][0].isConfigured // false')
EMAIL_LOCAL=$(echo "$CH" | jq -r '[.[] | select(.channel=="EMAIL")][0].isLocal // false')
if [[ "$EMAIL_CONF" == "true" && "$EMAIL_LOCAL" != "true" ]]; then fail "el API tiene correo real (Brevo): esta prueba no corre así; levante el API sin llave (scripts/api-para-pruebas.ps1)"; fi
ok "sin correo real"

# SALES_ORDERS viene apagado en una base recién creada y solo el administrador de la plataforma lo enciende (con reautenticación). Encenderlo otra vez no hace daño.
PEMAIL="${TEIKEM_PLATFORM_EMAIL:-teikem+support@cerevelo.com}"; PPASS="${TEIKEM_PLATFORM_PASSWORD:-$PASS}"
step "módulo SALES_ORDERS encendido"
PT=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$PEMAIL\",\"password\":\"$PPASS\",\"tenantId\":$TID,\"deviceInfo\":\"smoke-confirmacion-pedido\"}")" | jq -r .tokens.accessToken)
PTOK=$(expect 200 "$(req POST /api/v1/auth/reauth "{\"password\":\"$PPASS\"}" "$PT")" | jq -r .accessToken)
expect 200 "$(req PUT /api/v1/modules/SALES_ORDERS '{"isEnabled":true}' "$PTOK")" | jq -e '.[] | select(.key=="SALES_ORDERS") | .isEnabled' >/dev/null || fail "encender SALES_ORDERS"
ok "SALES_ORDERS encendido"

setmode() { expect 200 "$(req PUT /api/v1/tenant/settings "{\"salesSubmitReauthMode\":\"$1\"}")" | jq -r .salesSubmitReauthMode; }

step "ajuste de la compañía: por omisión ALWAYS, valor inválido 400"
SET=$(expect 200 "$(req GET /api/v1/tenant/settings)")
[[ "$(echo "$SET" | jq -r '.salesSubmitReauthMode')" =~ ^(ALWAYS|WINDOW|TRUSTED_NETWORK)$ ]] || fail "salesSubmitReauthMode: $(echo "$SET" | jq -c '.salesSubmitReauthMode')"
TNE=$(echo "$SET" | jq -r '.trustedNetworkEnabled'); [[ "$TNE" =~ ^(true|false)$ ]] || fail "trustedNetworkEnabled: $TNE"
[[ "$(setmode ALWAYS)" == "ALWAYS" ]] || fail "guardar ALWAYS"
E=$(expect 400 "$(req PUT /api/v1/tenant/settings '{"salesSubmitReauthMode":"NEVER"}')"); msg "$E" "$MODE_INVALID"
echo "$E" | jq -e '.errors.salesSubmitReauthMode' >/dev/null || fail "el 400 va en salesSubmitReauthMode: $E"
[[ "$(expect 200 "$(req GET /api/v1/tenant/settings)" | jq -r .salesSubmitReauthMode)" == "ALWAYS" ]] || fail "el valor inválido no se guardó"
ok "ALWAYS; NEVER 400 con el mensaje exacto; red de confianza encendida en el servidor: $TNE"

step "vendedor (sales.create) y un usuario solo con sales.view"
RS="Ventas confirmación $TS"; RV="Solo ver $TS"
expect 200 "$(req POST /api/v1/roles "{\"name\":\"$RS\",\"permissions\":[\"sales.view\",\"sales.create\"]}")" >/dev/null
expect 200 "$(req POST /api/v1/roles "{\"name\":\"$RV\",\"permissions\":[\"sales.view\"]}")" >/dev/null
SEMAIL="confirma$TS@teikem.local"; VEMAIL="soloveo$TS@teikem.local"
expect 200 "$(req POST /api/v1/users "{\"email\":\"$SEMAIL\",\"fullName\":\"Vendedor Confirma $TS\",\"password\":\"$PASS\",\"roles\":[\"$RS\"]}")" >/dev/null
expect 200 "$(req POST /api/v1/users "{\"email\":\"$VEMAIL\",\"fullName\":\"Solo Ver $TS\",\"password\":\"$PASS\",\"roles\":[\"$RV\"]}")" >/dev/null
TS1=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$SEMAIL\",\"password\":\"$PASS\",\"deviceInfo\":\"smoke-confirmacion-pedido\"}")" | jq -r .tokens.accessToken)
TV1=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$VEMAIL\",\"password\":\"$PASS\",\"deviceInfo\":\"smoke-confirmacion-pedido\"}")" | jq -r .tokens.accessToken)
expect 403 "$(req GET "$SO/submit-auth" '' "$TV1")" >/dev/null
ok "vendedor; sin sales.create submit-auth 403"

step "cliente, almacén y producto con existencia"
CP=$(expect 200 "$(req POST /api/v1/clients "{\"name\":\"Farmacia Confirma $TS\",\"contract\":{\"startDate\":\"2026-01-01\"}}")" | jq -r .publicId)
W=$(expect 200 "$(req POST /api/v1/warehouses "{\"code\":\"K$TS\",\"name\":\"Confirma $TS\"}")" | jq -r .warehouse.publicId)
ZP=$(expect 200 "$(req POST "/api/v1/warehouses/$W/zones" '{"code":"PCK","name":"Picking","zoneType":"PICKING"}')" | jq -r .id)
BP=$(expect 200 "$(req POST "/api/v1/warehouses/$W/bins" "{\"zoneId\":$ZP,\"code\":\"P-01\"}")" | jq -r .id)
PN=$(expect 200 "$(req POST /api/v1/products "{\"sku\":\"CF$TS\",\"name\":\"Producto confirma $TS\",\"purchaseCost\":2,\"salePrice\":7}")" | jq -r .product.publicId)
expect 200 "$(req POST /api/v1/inventory/adjustments "$(jq -cn --arg p "$PN" --arg w "$W" --argjson b "$BP" '{productPublicId:$p,warehousePublicId:$w,binId:$b,quantity:50,reason:"FOUND",notes:"humo confirmación"}')")" >/dev/null
draft() { expect 200 "$(req POST $SO "$(jq -cn --arg w "$W" --arg c "$CP" --arg n "$PN" '{warehousePublicId:$w,clientPublicId:$c,deliveryMode:"PICKUP",lines:[{productPublicId:$n,quantity:1}]}')" "$TS1")" | jq -r .publicId; }
submit() { req POST "$SO/$1/submit" "$2" "$TS1"; }
ok "cliente $CP"

step "ALWAYS: qué pedir y SESSION 400"
A=$(expect 200 "$(req GET "$SO/submit-auth" '' "$TS1")")
[[ "$(echo "$A" | jq -r '[.mode, .requiresPassword, .sessionAllowed, .trustedNetworkSkipsMfa] | map(tostring) | join(" ")')" == "ALWAYS true false false" ]] || fail "submit-auth ALWAYS: $A"
[[ "$(echo "$A" | jq -r '.trustedNetworkEnabled')" == "$TNE" ]] || fail "trustedNetworkEnabled distinto de los ajustes: $A"
echo "$A" | jq -e '(.windowMinutes | type) == "number" and (.requiresMfaCode | type) == "boolean" and (.biometricAllowed | type) == "boolean" and (.sessionVerified | type) == "boolean"' >/dev/null || fail "campos de submit-auth: $A"
D1=$(draft)
E=$(expect 400 "$(submit "$D1" '{"authMethod":"SESSION"}')"); msg "$E" "$SESSION_NOT_ALLOWED"
echo "$E" | jq -e '.errors.authMethod' >/dev/null || fail "el 400 va en authMethod: $E"
# 2026-12-30: el pedido guiado de la web envía con WEB, sin confirmación (el mismo camino que /request: no queda submittedWithAuth)
DW=$(draft)
SW=$(expect 200 "$(submit "$DW" '{"authMethod":"WEB"}')")
[[ "$(echo "$SW" | jq -r '.status + " " + (.terms.submittedWithAuth // "-")')" == "REQUESTED -" ]] || fail "envío WEB: $(echo "$SW" | jq -c '{status,terms}')"
ok "ALWAYS: contraseña siempre; SESSION 400 con el mensaje exacto; WEB sin confirmación"

step "WINDOW: primer envío con contraseña, el siguiente con SESSION sin pedir nada"
[[ "$(setmode window)" == "WINDOW" ]] || fail "guardar WINDOW"
B=$(expect 200 "$(req GET "$SO/submit-auth" '' "$TS1")")
[[ "$(echo "$B" | jq -r '[.mode, .requiresPassword, .sessionAllowed] | map(tostring) | join(" ")')" == "WINDOW true false" ]] || fail "submit-auth WINDOW antes: $B"
E=$(expect 403 "$(submit "$D1" '{"authMethod":"SESSION"}')"); msg "$E" "aal2_required"
E=$(expect 400 "$(submit "$D1" '{"authMethod":"PASSWORD","password":"equivocada"}')"); msg "$E" "Contraseña incorrecta."
echo "$E" | jq -e '.errors.password' >/dev/null || fail "el 400 va en password: $E"
S1=$(expect 200 "$(submit "$D1" "$(jq -cn --arg p "$PASS" '{authMethod:"PASSWORD",password:$p}')")")
[[ "$(echo "$S1" | jq -r '.status + " " + .terms.submittedWithAuth')" == "REQUESTED PASSWORD" ]] || fail "primer envío: $(echo "$S1" | jq -c '{status,terms}')"
C=$(expect 200 "$(req GET "$SO/submit-auth" '' "$TS1")")
[[ "$(echo "$C" | jq -r '[.sessionVerified, .requiresPassword, .requiresMfaCode, .sessionAllowed, .biometricAllowed] | map(tostring) | join(" ")')" == "true false false true true" ]] || fail "submit-auth WINDOW después: $C"
echo "$C" | jq -e '.sessionVerifiedUntilUtc != null' >/dev/null || fail "sessionVerifiedUntilUtc: $C"
D2=$(draft)
S2=$(expect 200 "$(submit "$D2" '{"authMethod":"SESSION"}')")
[[ "$(echo "$S2" | jq -r '.status + " " + .terms.submittedWithAuth')" == "REQUESTED SESSION" ]] || fail "segundo envío: $(echo "$S2" | jq -c '{status,terms}')"
ok "SESSION sin verificación 403; contraseña equivocada 400; PASSWORD y luego SESSION"

step "TRUSTED_NETWORK: SESSION 400 y desde 127.0.0.1 como ALWAYS"
[[ "$(setmode TRUSTED_NETWORK)" == "TRUSTED_NETWORK" ]] || fail "guardar TRUSTED_NETWORK"
T=$(expect 200 "$(req GET "$SO/submit-auth" '' "$TS1")")
[[ "$(echo "$T" | jq -r '[.mode, .requiresPassword, .trustedNetworkSkipsMfa, .sessionAllowed] | map(tostring) | join(" ")')" == "TRUSTED_NETWORK true false false" ]] || fail "submit-auth TRUSTED_NETWORK: $T"
D3=$(draft)
E=$(expect 400 "$(submit "$D3" '{"authMethod":"SESSION"}')"); msg "$E" "$SESSION_NOT_ALLOWED"
S3=$(expect 200 "$(submit "$D3" "$(jq -cn --arg p "$PASS" '{authMethod:"PASSWORD",password:$p}')")")
[[ "$(echo "$S3" | jq -r '.terms.submittedWithAuth')" == "PASSWORD" ]] || fail "envío TRUSTED_NETWORK: $(echo "$S3" | jq -c .terms)"
ok "SESSION 400; la contraseña envía"

step "bitácora de seguridad: REAUTH sales_submit con el método y el modo"
EV=$(expect 200 "$(req GET "/api/v1/audit/security-events?eventType=REAUTH&take=200")")
for pair in "PASSWORD WINDOW" "SESSION WINDOW" "PASSWORD TRUSTED_NETWORK"; do
  set -- $pair
  echo "$EV" | jq -e --arg m "$1" --arg mo "$2" --arg o1 "$(echo "$S1" | jq -r .number)" '[.items[] | select(.detailJson != null) | .detailJson | fromjson
    | select(.stage == "sales_submit" and .method == $m and .mode == $mo)] | length >= 1' >/dev/null || fail "falta el evento $1 / $2"
done
echo "$EV" | jq -e --arg n "$(echo "$S2" | jq -r .number)" '[.items[] | select(.detailJson != null) | .detailJson | fromjson | select(.number == $n and .method == "SESSION")] | length == 1' >/dev/null \
  || fail "el envío con SESSION no quedó en la bitácora"
ok "tres eventos del envío"

step "la compañía vuelve a ALWAYS"
[[ "$(setmode ALWAYS)" == "ALWAYS" ]] || fail "volver a ALWAYS"
ok "ALWAYS"

printf '\n\033[1;32mHumo de la confirmación del envío del pedido (Lote 261): todo bien.\033[0m\n'
