#!/usr/bin/env bash
# Prueba de humo del recibo con lotes obligatorios y del recibo repartido (Lote 262) contra un API levantado: el aviso de llegada con lote sin vencimiento (400), la captura de un
# lote sin vencimiento (400), una orden de compra de 100 recibida como 60 del lote A en una posición y 40 del lote B en otra con POST /receipts/{id}/lines/{lineId}/split (líneas
# hermanas, lo esperado repartido, 400 con una sola parte, 409 con rowVersion vieja, quitar la hermana sí y la única no), confirmada SIN diferencia (RECEIVED/PUTAWAY, la orden
# RECEIVED), la recolección que propone el lote que vence primero (FEFO) y un lote viejo sin vencimiento que el recibo exige y completa (otra fecha → 409).
# Cada mensaje de error se compara con el texto exacto.
# NUNCA contra Brevo ni correo real: se NIEGA a correr si el canal EMAIL está configurado y no es local (buzón). Solo contra un API en Development, nunca contra TEST ni producción: crea datos
# con el sufijo $TS (almacén, cliente, proveedor, productos, orden de compra, recibos) y no los borra.
# Requiere: curl, jq. Uso: scripts/smoke-recibo-lotes.sh [base_url]   (API de pruebas: scripts/api-para-pruebas.ps1, con Auth__Onboarding__Enabled=false)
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
TS=$(date +%s)
dplus() { date -u -d "+$1 days" +%Y-%m-%d; }
SOON=$(dplus 20); LATER=$(dplus 300)

step "login"
TOKEN=$(expect 200 "$(req POST /api/v1/auth/login "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"deviceInfo\":\"smoke-recibo-lotes\"}")" | jq -r .tokens.accessToken); ok "token"
TID=$(expect 200 "$(req GET /api/v1/me)" | jq -r .tenantId)

step "guarda de correo: nunca contra Brevo"
CH=$(expect 200 "$(req GET /api/v1/notifications/channels)")
EMAIL_CONF=$(echo "$CH" | jq -r '[.[] | select(.channel=="EMAIL")][0].isConfigured // false')
EMAIL_LOCAL=$(echo "$CH" | jq -r '[.[] | select(.channel=="EMAIL")][0].isLocal // false')
if [[ "$EMAIL_CONF" == "true" && "$EMAIL_LOCAL" != "true" ]]; then fail "el API tiene correo real (Brevo): esta prueba no corre así; levante el API sin llave (scripts/api-para-pruebas.ps1)"; fi
ok "sin correo real"

# Los módulos (WMS_LOTSERIAL, PURCHASING) los enciende solo el administrador de la plataforma, con reautenticación. Encender uno que ya está encendido no hace daño.
PEMAIL="${TEIKEM_PLATFORM_EMAIL:-teikem+support@cerevelo.com}"; PPASS="${TEIKEM_PLATFORM_PASSWORD:-$PASS}"
platform_token() {
  local t; t=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$PEMAIL\",\"password\":\"$PPASS\",\"tenantId\":$1,\"deviceInfo\":\"smoke-recibo-lotes\"}")" | jq -r .tokens.accessToken)
  expect 200 "$(req POST /api/v1/auth/reauth "{\"password\":\"$PPASS\"}" "$t")" | jq -r .accessToken; }
enable_module() { # TOKEN_PLATAFORMA MODULO: lo enciende y, si el API dice «'X' depende de 'Y'», enciende Y antes
  local ptok=$1 want=$2 mod=$2 r c dep
  for _ in 1 2 3 4 5 6 7 8; do
    r=$(req PUT /api/v1/modules/$mod '{"isEnabled":true}' "$ptok"); c=$(echo "$r" | tail -n1)
    if [[ "$c" == "200" ]]; then [[ "$mod" == "$want" ]] && return 0; mod=$want; continue; fi
    dep=$(echo "$r" | sed '$d' | jq -r '.title' | sed -n "s/.*depende de '\([A-Z_]*\)'.*/\1/p"); [[ -n "$dep" ]] || fail "no se pudo encender $mod: $r"
    mod=$dep
  done
  fail "$want no quedó encendido: $r"; }
PTOK=$(platform_token "$TID"); enable_module "$PTOK" WMS_LOTSERIAL; enable_module "$PTOK" PURCHASING; ok "WMS_LOTSERIAL y PURCHASING encendidos"

step "almacén con recepción y dos posiciones de picking, cliente, proveedor y productos por lote"
W=$(expect 200 "$(req POST /api/v1/warehouses "{\"code\":\"L$TS\",\"name\":\"Lotes $TS\"}")" | jq -r .warehouse.publicId)
ZS=$(expect 200 "$(req POST "/api/v1/warehouses/$W/zones" '{"code":"STG","name":"Recepcion","zoneType":"STAGING"}')" | jq -r .id)
ZP=$(expect 200 "$(req POST "/api/v1/warehouses/$W/zones" '{"code":"PCK","name":"Picking","zoneType":"PICKING"}')" | jq -r .id)
BS=$(expect 200 "$(req POST "/api/v1/warehouses/$W/bins" "{\"zoneId\":$ZS,\"code\":\"S-01\"}")" | jq -r .id)
B1=$(expect 200 "$(req POST "/api/v1/warehouses/$W/bins" "{\"zoneId\":$ZP,\"code\":\"P-01\"}")" | jq -r .id)
B2=$(expect 200 "$(req POST "/api/v1/warehouses/$W/bins" "{\"zoneId\":$ZP,\"code\":\"P-02\"}")" | jq -r .id)
C=$(expect 200 "$(req POST /api/v1/clients "{\"name\":\"Lotes cliente $TS\",\"contract\":{\"startDate\":\"2026-01-01\"}}")" | jq -r .publicId)
PL=$(expect 200 "$(req POST /api/v1/products "{\"sku\":\"LT$TS\",\"name\":\"Jarabe $TS\",\"trackingType\":\"LOT\",\"purchaseCost\":1}")" | jq -r .product.publicId)
PC=$(expect 200 "$(req POST /api/v1/products "{\"sku\":\"LC$TS\",\"name\":\"Crema $TS\",\"trackingType\":\"LOT\",\"ownerClientPublicId\":\"$C\"}")" | jq -r .product.publicId)
SUP=$(expect 200 "$(req POST /api/v1/suppliers "{\"name\":\"Proveedor lotes $TS\"}")" | jq -r .id); ok "W=$W P-01=$B1 P-02=$B2"

step "vencimiento obligatorio: aviso de llegada y captura"
R=$(expect 400 "$(req POST /api/v1/asns "$(jq -cn --arg w "$W" --arg c "$C" --arg p "$PC" '{warehousePublicId:$w,clientPublicId:$c,lines:[{productPublicId:$p,expectedQty:5,lotNumber:"SINFECHA"}]}')")")
echo "$R" | jq -e '.errors["lines[0].expiryDate"][0]=="Indique el vencimiento del lote."' >/dev/null || fail "aviso con lote sin vencimiento: $R"
expect 200 "$(req POST /api/v1/asns "$(jq -cn --arg w "$W" --arg c "$C" --arg p "$PC" --arg e "$LATER" '{warehousePublicId:$w,clientPublicId:$c,lines:[{productPublicId:$p,expectedQty:5,lotNumber:"CONFECHA",expiryDate:$e},{productPublicId:$p,expectedQty:1}]}')")" >/dev/null
R=$(expect 400 "$(req POST /api/v1/receipts "$(jq -cn --arg w "$W" --argjson s "$BS" --arg p "$PL" '{warehousePublicId:$w,type:"BLIND",stagingBinId:$s,lines:[{productPublicId:$p,receivedQty:2,lot:{number:"SINFECHA"}}]}')")")
echo "$R" | jq -e --arg m "El producto LT$TS se controla por lote: indique la fecha de vencimiento del lote." '.errors["lines[0].lot"][0]==$m' >/dev/null || fail "captura de lote sin vencimiento: $R"
ok "400 «Indique el vencimiento del lote.» y 400 «…indique la fecha de vencimiento del lote.»"

step "orden de compra de 100 del producto por lote"
PO=$(expect 200 "$(req POST /api/v1/purchase-orders "$(jq -cn --argjson s "$SUP" --arg w "$W" --arg p "$PL" '{supplierId:$s,warehousePublicId:$w,lines:[{productPublicId:$p,qtyOrdered:100,unitCost:2}]}')")" | jq -r .publicId)
expect 200 "$(req POST "/api/v1/purchase-orders/$PO/send" '{}')" | jq -e '.statusCode=="SENT"' >/dev/null || fail "enviar la orden"
RC=$(expect 200 "$(req POST /api/v1/receipts "$(jq -cn --arg o "$PO" --argjson s "$BS" '{purchaseOrderPublicId:$o,stagingBinId:$s,receivingMode:"DIRECT"}')")")
RP=$(echo "$RC" | jq -r .header.publicId); LID=$(echo "$RC" | jq -r '.lines[0].id'); RV=$(echo "$RC" | jq -r .rowVersion)
echo "$RC" | jq -e '(.lines|length)==1 and .lines[0].expectedQty==100 and .lines[0].splitCount==1 and .lines[0].documentExpectedQty==100' >/dev/null || fail "recibo contra la orden: $RC"; ok "recibo $(echo "$RC" | jq -r .header.number) directo"

step "repartir la línea: 60 del lote A en P-01 y 40 del lote B en P-02"
split() { req POST "/api/v1/receipts/$RP/lines/$1/split" "$2"; }
R=$(expect 400 "$(split "$LID" '{"parts":[{"receivedQty":100}]}')"); echo "$R" | jq -e '.errors.parts[0]=="Indique al menos dos partes para repartir la línea."' >/dev/null || fail "una sola parte: $R"
R=$(expect 409 "$(split "$LID" "$(jq -cn '{parts:[{receivedQty:60},{receivedQty:40}],rowVersion:"AAAAAAAAAAE="}')")"); msg "$R" "El registro fue modificado por otro usuario; recargue e intente de nuevo."
PARTS=$(jq -cn --arg a "A$TS" --arg b "B$TS" --arg ea "$SOON" --arg eb "$LATER" --argjson b1 "$B1" --argjson b2 "$B2" --arg rv "$RV" \
  '{parts:[{receivedQty:60,lot:{number:$a,expiryDate:$ea},targetBinId:$b1},{receivedQty:40,lot:{number:$b,expiryDate:$eb},targetBinCode:"P-02"}],rowVersion:$rv}')
S=$(expect 200 "$(split "$LID" "$PARTS")")
echo "$S" | jq -e --arg a "A$TS" --arg b "B$TS" '(.lines|length)==2 and ([.lines[].asnLineId]|unique|length)==1 and .lines[0].lotNumber==$a and .lines[0].expectedQty==60 and .lines[1].lotNumber==$b and .lines[1].expectedQty==40 and all(.lines[]; .splitCount==2 and .documentExpectedQty==100 and .varianceQty==0) and .header.statusCode=="RECEIVING"' >/dev/null || fail "reparto: $S"
SIB=$(echo "$S" | jq -r '.lines[1].id')
D=$(expect 200 "$(req DELETE "/api/v1/receipts/$RP/lines/$SIB")"); echo "$D" | jq -e '(.lines|length)==1 and .lines[0].expectedQty==100 and .lines[0].receivedQty==60' >/dev/null || fail "quitar la hermana: $D"
R=$(expect 409 "$(req DELETE "/api/v1/receipts/$RP/lines/$LID")"); msg "$R" "Las líneas del aviso de llegada no se eliminan; capture 0 como recibido."
S=$(expect 200 "$(split "$LID" "$(jq -cn --arg b "B$TS" --argjson b2 "$B2" '{parts:[{receivedQty:60},{receivedQty:40,lot:{number:$b},targetBinId:$b2}]}')")")
echo "$S" | jq -e '(.lines|length)==2 and .lines[1].expectedQty==40' >/dev/null || fail "volver a repartir (B ya tiene vencimiento): $S"
ok "400 una parte, 409 rowVersion, dos hermanas 60/40, quitar la hermana 200 y la única 409"

step "confirmar: sin diferencia y la orden de compra recibida"
F=$(expect 200 "$(req POST "/api/v1/receipts/$RP/confirm" '{}')")
echo "$F" | jq -e '.header.statusCode=="PUTAWAY" and (.header.hasVariance|not) and .header.receivedQty==100' >/dev/null || fail "confirmación: $(echo "$F" | jq -c .header)"
expect 200 "$(req GET "/api/v1/purchase-orders/$PO")" | jq -e '.statusCode=="RECEIVED"' >/dev/null || fail "la orden de compra no quedó RECEIVED"
bal() { expect 200 "$(req GET "/api/v1/inventory/balances?warehousePublicIds=$W&productPublicIds=$PL&lotNumber=$1&includeZero=true")" | jq --argjson b "$2" '([.items[] | select(.binId==$b) | .qtyOnHand] | add // 0) + 0'; }
[[ $(bal "A$TS" "$B1") == 60 && $(bal "B$TS" "$B2") == 40 ]] || fail "existencia por lote y posición: A/P-01=$(bal "A$TS" "$B1") B/P-02=$(bal "B$TS" "$B2")"
ok "PUTAWAY sin diferencia, OC RECEIVED, 60 de A en P-01 y 40 de B en P-02"

step "la recolección propone el lote que vence primero (FEFO)"
PB=$(expect 200 "$(req POST /api/v1/pick-batches "$(jq -cn --arg w "$W" --arg p "$PL" '{warehousePublicId:$w,lines:[{productPublicId:$p,quantity:5}]}')")")
echo "$PB" | jq -e --arg a "A$TS" '[.lines[] | .lotNumber] == [$a]' >/dev/null || fail "FEFO: $(echo "$PB" | jq -c '[.lines[] | {lotNumber,quantity}]')"
expect 204 "$(req DELETE "/api/v1/pick-batches/$(echo "$PB" | jq -r .publicId)" '{}')" >/dev/null; ok "lote A$TS"

step "un lote viejo sin vencimiento: el recibo lo exige y lo completa"
expect 200 "$(req POST /api/v1/inventory/adjustments "$(jq -cn --arg p "$PL" --arg w "$W" --argjson b "$B1" '{productPublicId:$p,warehousePublicId:$w,binId:$b,quantity:1,reason:"FOUND",notes:"humo lote viejo",lot:{number:"VIEJO"}}')")" >/dev/null
blindlot() { req POST /api/v1/receipts "$(jq -cn --arg w "$W" --argjson s "$BS" --arg p "$PL" --argjson lot "$1" '{warehousePublicId:$w,type:"BLIND",stagingBinId:$s,lines:[{productPublicId:$p,receivedQty:1,lot:$lot}]}')"; }
R=$(expect 400 "$(blindlot '{"number":"VIEJO"}')"); echo "$R" | jq -e --arg m "El producto LT$TS se controla por lote: indique la fecha de vencimiento del lote." '.errors["lines[0].lot"][0]==$m' >/dev/null || fail "lote viejo sin fecha: $R"
OK=$(expect 200 "$(blindlot "$(jq -cn --arg e "$LATER" '{number:"VIEJO",expiryDate:$e}')")")
echo "$OK" | jq -e --arg e "$LATER" '.lines[0].expiryDate==$e' >/dev/null || fail "el lote no se completó: $OK"
expect 200 "$(req GET "/api/v1/products/$PL/lots")" | jq -e --arg e "$LATER" '[.[] | select(.lotNumber=="VIEJO")][0].expiryDate==$e' >/dev/null || fail "el lote VIEJO no quedó con vencimiento"
R=$(expect 409 "$(blindlot "$(jq -cn --arg e "$SOON" '{number:"VIEJO",expiryDate:$e}')")"); msg "$R" "El lote VIEJO ya existe con otras fechas; corrija las fechas o use otro número de lote."
expect 204 "$(req DELETE "/api/v1/receipts/$(echo "$OK" | jq -r .header.publicId)")" >/dev/null
ok "400 sin fecha, 200 la completa, 409 con otra fecha"

printf '\n\033[1;32mSMOKE RECIBO CON LOTES OK\033[0m\n'
