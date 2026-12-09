#!/usr/bin/env bash
# Prueba de humo del pedido de venta SIN CONEXIÓN — servidor y contrato (Lote 266) contra un API levantado: el ajuste de la compañía (salesOfflineMaxAgeHours, 400 con el
# mensaje exacto fuera de 1..720), la descarga /api/v1/sync/sales (meta, clients, products, prices, stock; take > 500 y cursor ajeno = 400), 403 sin sales.offline y con el
# módulo SALES_ORDERS apagado, la validación del envío (modo, cantidad de pedidos), CHECK (borrador sin reservar), la repetición sin duplicar, SUBMIT con la contraseña
# (orden solicitada, una sola) y la contraseña equivocada (400). Los motivos por pedido (faltante, vencido, precio, carrera de dos envíos) y la prueba dorada de precios
# los cubren las pruebas con SQL Server (Lote266SalesOfflineSqlTests). Cada mensaje de error se compara con el texto exacto (X-Lang: es).
# NUNCA contra Brevo ni correo real: se NIEGA a correr si el canal EMAIL está configurado y no es local (buzón). No verifica correos. Solo contra un API en
# Development, nunca contra TEST ni producción: crea datos con el sufijo $TS (roles, usuarios, cliente, almacén, producto, órdenes) y no los borra; al final deja la
# compañía en ALWAYS y con 72 horas (los valores por omisión).
# Requiere: curl, jq, uuidgen o python3. Uso: scripts/smoke-ventas-sin-conexion.sh [base_url]   (API de pruebas: scripts/api-para-pruebas.ps1, con Auth__Onboarding__Enabled=false)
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
uuid() { if command -v uuidgen >/dev/null; then uuidgen | tr 'A-Z' 'a-z'; else python3 -c 'import uuid; print(uuid.uuid4())'; fi; }
SYNC=/api/v1/sync/sales
SO=/api/v1/sales-orders
TS=$(date +%s)
MAX_AGE_INVALID="Las horas de antigüedad de la descarga de ventas deben estar entre 1 y 720."
MODE_INVALID="El modo debe ser CHECK o SUBMIT."
COUNT_INVALID="Mande entre 1 y 20 pedidos por sincronización."
TAKE_INVALID="El máximo por página es 500."
CURSOR_INVALID="El cursor no es válido."
MODULE_OFF="El módulo 'SALES_ORDERS' no está habilitado para esta compañía."

step "login"
TOKEN=$(expect 200 "$(req POST /api/v1/auth/login "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"deviceInfo\":\"smoke-ventas-sin-conexion\"}")" | jq -r .tokens.accessToken); ok "token"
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
PT=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$PEMAIL\",\"password\":\"$PPASS\",\"tenantId\":$TID,\"deviceInfo\":\"smoke-ventas-sin-conexion\"}")" | jq -r .tokens.accessToken)
PTOK=$(expect 200 "$(req POST /api/v1/auth/reauth "{\"password\":\"$PPASS\"}" "$PT")" | jq -r .accessToken)
module() { expect 200 "$(req PUT /api/v1/modules/SALES_ORDERS "{\"isEnabled\":$1}" "$PTOK")" | jq -e --argjson v "$1" '.[] | select(.key=="SALES_ORDERS") | .isEnabled == $v' >/dev/null || fail "SALES_ORDERS = $1"; }
module true
ok "SALES_ORDERS encendido"

step "ajuste de la compañía: horas de la descarga (1..720) y confirmación ALWAYS"
expect 200 "$(req PUT /api/v1/tenant/settings '{"salesSubmitReauthMode":"ALWAYS"}')" >/dev/null
[[ "$(expect 200 "$(req GET /api/v1/tenant/settings)" | jq -r '.salesOfflineMaxAgeHours | type')" == "number" ]] || fail "salesOfflineMaxAgeHours en los ajustes"
for bad in 0 721; do
  E=$(expect 400 "$(req PUT /api/v1/tenant/settings "{\"salesOfflineMaxAgeHours\":$bad}")"); msg "$E" "$MAX_AGE_INVALID"
  echo "$E" | jq -e '.errors.salesOfflineMaxAgeHours' >/dev/null || fail "el 400 va en salesOfflineMaxAgeHours: $E"
done
[[ "$(expect 200 "$(req PUT /api/v1/tenant/settings '{"salesOfflineMaxAgeHours":48}')" | jq -r .salesOfflineMaxAgeHours)" == "48" ]] || fail "guardar 48"
ok "0 y 721 dan 400 con el mensaje exacto; 48 se guarda"

step "vendedor (sales.create + sales.offline) y uno sin sales.offline"
RS="Ventas sin conexión $TS"; RN="Ventas en línea $TS"
expect 200 "$(req POST /api/v1/roles "{\"name\":\"$RS\",\"permissions\":[\"sales.view\",\"sales.create\",\"sales.offline\"]}")" >/dev/null
expect 200 "$(req POST /api/v1/roles "{\"name\":\"$RN\",\"permissions\":[\"sales.view\",\"sales.create\"]}")" >/dev/null
SEMAIL="sinconexion$TS@teikem.local"; NEMAIL="enlinea$TS@teikem.local"
expect 200 "$(req POST /api/v1/users "{\"email\":\"$SEMAIL\",\"fullName\":\"Vendedor Sin Conexión $TS\",\"password\":\"$PASS\",\"roles\":[\"$RS\"]}")" >/dev/null
expect 200 "$(req POST /api/v1/users "{\"email\":\"$NEMAIL\",\"fullName\":\"Vendedor En Línea $TS\",\"password\":\"$PASS\",\"roles\":[\"$RN\"]}")" >/dev/null
TS1=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$SEMAIL\",\"password\":\"$PASS\",\"deviceInfo\":\"smoke-ventas-sin-conexion\"}")" | jq -r .tokens.accessToken)
TN1=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$NEMAIL\",\"password\":\"$PASS\",\"deviceInfo\":\"smoke-ventas-sin-conexion\"}")" | jq -r .tokens.accessToken)
for path in meta clients products prices stock; do expect 403 "$(req GET "$SYNC/$path" '' "$TN1")" >/dev/null; done
expect 403 "$(req POST "$SYNC/orders" '{"mode":"CHECK","orders":[]}' "$TN1")" >/dev/null
ok "sin sales.offline: 403 en la descarga y en el envío"

step "cliente, almacén y producto con existencia"
CP=$(expect 200 "$(req POST /api/v1/clients "{\"name\":\"Farmacia Sin Conexión $TS\",\"contract\":{\"startDate\":\"2026-01-01\"}}")" | jq -r .publicId)
W=$(expect 200 "$(req POST /api/v1/warehouses "{\"code\":\"O$TS\",\"name\":\"Sin conexión $TS\"}")" | jq -r .warehouse.publicId)
ZP=$(expect 200 "$(req POST "/api/v1/warehouses/$W/zones" '{"code":"PCK","name":"Picking","zoneType":"PICKING"}')" | jq -r .id)
BP=$(expect 200 "$(req POST "/api/v1/warehouses/$W/bins" "{\"zoneId\":$ZP,\"code\":\"P-01\"}")" | jq -r .id)
PN=$(expect 200 "$(req POST /api/v1/products "{\"sku\":\"OF$TS\",\"name\":\"Producto sin conexión $TS\",\"purchaseCost\":2,\"salePrice\":7}")" | jq -r .product.publicId)
expect 200 "$(req POST /api/v1/inventory/adjustments "$(jq -cn --arg p "$PN" --arg w "$W" --argjson b "$BP" '{productPublicId:$p,warehousePublicId:$w,binId:$b,quantity:50,reason:"FOUND",notes:"humo sin conexión"}')")" >/dev/null
ok "cliente $CP, producto $PN"

step "descarga: meta, cartera, productos, precios y existencias"
M=$(expect 200 "$(req GET "$SYNC/meta" '' "$TS1")")
[[ "$(echo "$M" | jq -r '[.maxAgeHours, .warnAgeHours, .maxOrdersPerPush, .maxPageSize, .submitMode] | map(tostring) | join(" ")')" == "48 12 20 500 ALWAYS" ]] || fail "meta: $(echo "$M" | jq -c '{maxAgeHours,warnAgeHours,maxOrdersPerPush,maxPageSize,submitMode}')"
echo "$M" | jq -e '(.generatedAtUtc | type) == "string" and (.warehouses | length) >= 1 and ([.warehouses[] | select(.isMain)] | length) == 1 and (.paymentMethods | length) >= 1 and (.counts.clients >= 1)' >/dev/null || fail "meta: $M"
# la cartera completa (el administrador sin ruta: todos los activos), página por página
CURSOR=""; FOUND=""; PAGES=0
while :; do
  Q="$SYNC/clients?take=200"; [[ -n "$CURSOR" ]] && Q="$Q&cursor=$CURSOR"
  PG=$(expect 200 "$(req GET "$Q" '' "$TS1")")
  [[ -n "$(echo "$PG" | jq -r --arg c "$CP" '.items[] | select(.publicId == $c) | .publicId')" ]] && FOUND=$(echo "$PG" | jq -c --arg c "$CP" '.items[] | select(.publicId == $c)')
  CURSOR=$(echo "$PG" | jq -r '.nextCursor // empty'); PAGES=$((PAGES + 1))
  [[ -z "$CURSOR" || $PAGES -gt 50 ]] && break
done
[[ -n "$FOUND" ]] || fail "el cliente $CP no vino en la cartera"
echo "$FOUND" | jq -e '(.credit.exposure | type) == "number" and (.overdue.decision | type) == "string" and (.paymentOptions | type) == "array" and (.status == "ACTIVE")' >/dev/null || fail "cliente: $FOUND"
P=$(expect 200 "$(req GET "$SYNC/products?take=500" '' "$TS1")")
CURSOR=$(echo "$P" | jq -r '.nextCursor // empty'); PRICE=$(echo "$P" | jq -r --arg p "$PN" '.items[] | select(.publicId == $p) | .price')
while [[ -z "$PRICE" && -n "$CURSOR" ]]; do P=$(expect 200 "$(req GET "$SYNC/products?take=500&cursor=$CURSOR" '' "$TS1")"); PRICE=$(echo "$P" | jq -r --arg p "$PN" '.items[] | select(.publicId == $p) | .price'); CURSOR=$(echo "$P" | jq -r '.nextCursor // empty'); done
[[ -n "$PRICE" ]] && jq -en --argjson p "$PRICE" '$p == 7' >/dev/null || fail "precio general del producto: $PRICE"
expect 200 "$(req GET "$SYNC/prices?take=50" '' "$TS1")" | jq -e '(.items | type) == "array" and (.serverTimeUtc | type) == "string"' >/dev/null || fail "prices"
expect 200 "$(req GET "$SYNC/stock" '' "$TS1")" | jq -e --arg p "$PN" '[.products[] | select(.productPublicId == $p)] | length == 1' >/dev/null || fail "stock del producto"
E=$(expect 400 "$(req GET "$SYNC/products?take=501" '' "$TS1")"); msg "$E" "$TAKE_INVALID"
E=$(expect 400 "$(req GET "$SYNC/clients?cursor=no-es-mio" '' "$TS1")"); msg "$E" "$CURSOR_INVALID"
E=$(expect 400 "$(req GET "$SYNC/prices?cursor=no-es-mio" '' "$TS1")"); msg "$E" "$CURSOR_INVALID"
ok "meta, cartera ($PAGES página(s)), precio general 7, precios, existencias; take 501 y cursor ajeno 400"

step "envío: validación del lote"
E=$(expect 400 "$(req POST "$SYNC/orders" '{"mode":"SEND","orders":[]}' "$TS1")"); msg "$E" "$MODE_INVALID"
E=$(expect 400 "$(req POST "$SYNC/orders" '{"mode":"CHECK","orders":[]}' "$TS1")"); msg "$E" "$COUNT_INVALID"
ok "modo y cantidad con el mensaje exacto"

KEY=$(uuid)
order() { jq -cn --arg k "$KEY" --argjson r "$1" --arg c "$CP" --arg w "$W" --arg p "$PN" --arg at "$(date -u -d '-15 min' +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u +%Y-%m-%dT%H:%M:%SZ)" \
  '{clientOrderKey:$k, revision:$r, capturedAtUtc:$at, clientPublicId:$c, warehousePublicId:$w, deliveryMode:"PICKUP", localConfirmation:"BIOMETRIC",
    lines:[{productPublicId:$p, quantity:2, expectedUnitPrice:7}]}'; }

step "CHECK: borrador en el servidor, sin reservar; repetir no duplica"
C1=$(expect 200 "$(req POST "$SYNC/orders" "$(jq -cn --argjson o "$(order 1)" '{mode:"CHECK", orders:[$o]}')" "$TS1")")
[[ "$(echo "$C1" | jq -r '.results[0] | .outcome + " " + .order.status')" == "CHECKED DRAFT" ]] || fail "CHECK: $C1"
OPID=$(echo "$C1" | jq -r '.results[0].order.publicId'); ONUM=$(echo "$C1" | jq -r '.results[0].order.number')
C2=$(expect 200 "$(req POST "$SYNC/orders" "$(jq -cn --argjson o "$(order 1)" '{mode:"CHECK", orders:[$o]}')" "$TS1")")
[[ "$(echo "$C2" | jq -r '.results[0].order.publicId')" == "$OPID" ]] || fail "la repetición creó otra orden: $C2"
D=$(expect 200 "$(req GET "$SO/$OPID" '' "$TS1")")
echo "$D" | jq -e '.status == "DRAFT" and .lines[0].qtyReserved == 0' >/dev/null || fail "el borrador reservó: $(echo "$D" | jq -c '{status,lines}')"
ok "$ONUM en borrador, sin reserva; la repetición devuelve la misma orden"

step "SUBMIT: contraseña equivocada 400; con la contraseña se solicita una sola vez"
E=$(expect 400 "$(req POST "$SYNC/orders" "$(jq -cn --argjson o "$(order 1)" '{mode:"SUBMIT", auth:{authMethod:"PASSWORD", password:"equivocada"}, orders:[$o]}')" "$TS1")")
msg "$E" "Contraseña incorrecta."; echo "$E" | jq -e '.errors.password' >/dev/null || fail "el 400 va en password: $E"
S1=$(expect 200 "$(req POST "$SYNC/orders" "$(jq -cn --argjson o "$(order 1)" --arg p "$PASS" '{mode:"SUBMIT", auth:{authMethod:"PASSWORD", password:$p}, orders:[$o]}')" "$TS1")")
[[ "$(echo "$S1" | jq -r '.results[0] | .outcome + " " + .order.status + " " + .order.number')" == "ACCEPTED REQUESTED $ONUM" ]] || fail "SUBMIT: $S1"
S2=$(expect 200 "$(req POST "$SYNC/orders" "$(jq -cn --argjson o "$(order 1)" --arg p "$PASS" '{mode:"SUBMIT", auth:{authMethod:"PASSWORD", password:$p}, orders:[$o]}')" "$TS1")")
[[ "$(echo "$S2" | jq -r '.results[0] | .outcome + " " + .order.number')" == "ACCEPTED $ONUM" ]] || fail "la repetición del SUBMIT: $S2"
D=$(expect 200 "$(req GET "$SO/$OPID" '' "$TS1")")
echo "$D" | jq -e '.status == "REQUESTED" and .lines[0].qtyReserved == 2 and .terms.submittedWithAuth == "PASSWORD"' >/dev/null || fail "orden solicitada: $(echo "$D" | jq -c '{status,terms}')"
L=$(expect 200 "$(req GET "$SO?q=$ONUM&take=50" '' "$TS1")")
[[ "$(echo "$L" | jq --arg n "$ONUM" '[.items[] | select(.number == $n)] | length')" == "1" ]] || fail "la orden quedó repetida: $L"
EV=$(expect 200 "$(req GET "/api/v1/audit/security-events?eventType=REAUTH&take=200")")
echo "$EV" | jq -e --arg n "$ONUM" '[.items[] | select(.detailJson != null) | .detailJson | fromjson | select(.stage == "sales_submit" and .number == $n and .offline == true)] | length == 1' >/dev/null \
  || fail "falta el evento REAUTH sales_submit con offline = true"
ok "$ONUM solicitada y reservada una sola vez; bitácora con offline = true"

step "módulo SALES_ORDERS apagado: 403 con el mensaje exacto"
module false
E=$(expect 403 "$(req GET "$SYNC/meta" '' "$TS1")"); msg "$E" "$MODULE_OFF"
module true
ok "403 «$MODULE_OFF»; encendido otra vez"

step "la compañía vuelve a 72 horas"
[[ "$(expect 200 "$(req PUT /api/v1/tenant/settings '{"salesOfflineMaxAgeHours":72}')" | jq -r .salesOfflineMaxAgeHours)" == "72" ]] || fail "volver a 72"
ok "72"

printf '\n\033[1;32mHumo del pedido de venta sin conexión (Lote 266): todo bien.\033[0m\n'
