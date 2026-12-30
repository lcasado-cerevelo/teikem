#!/usr/bin/env bash
# Prueba de humo del despacho por orden — tablero, documento de despacho y aviso al almacén (Lote 264) contra un API levantado: el tablero
# GET /api/v1/sales-dispatch/board (urgente primero en «Sale hoy», el buscador, el rango al revés 400 con el mensaje exacto, 403 sin la entrada de Recolección y
# empaque, y 403 sin el módulo WMS_LOTSERIAL si se puede apagar), el documento de despacho POST /api/v1/sales-dispatch/documents (400 vacío y con más de 100,
# 422 de un borrador, número DSP-##### asignado UNA vez y printCount que sube), una orden recolectada pasa a «Despachados», el aviso al almacén
# (SALES_ORDER_TO_DISPATCH: campana a quien recolecta, las dos reglas administradas —campana activa, correo al grupo apagado con «Un solo correo para todos»— y
# NINGÚN renglón de correo) y el 400 de «Un solo correo para todos» en un canal que no es el correo. Cada mensaje de error se compara con el texto exacto (X-Lang: es).
# NUNCA contra Brevo ni correo real: se NIEGA a correr si el canal EMAIL está configurado y no es local (buzón). No manda ni verifica correos. Solo contra un API en
# Development, nunca contra TEST ni producción: crea datos con el sufijo $TS (almacén, producto, cliente, consignatario, roles, usuarios, órdenes) y deja los módulos
# encendidos como estaban.
# Requiere: curl, jq. Uso: scripts/smoke-despacho-por-orden.sh [base_url]   (API de pruebas: scripts/api-para-pruebas.ps1, con Auth__Onboarding__Enabled=false)
set -euo pipefail
BASE="${1:-http://localhost:5000}"
EMAIL="${TEIKEM_ADMIN_EMAIL:-teikem+admin@cerevelo.com}"
PASS="${TEIKEM_ADMIN_PASSWORD:-Teikem_Admin_2026!}"
TMPD=$(mktemp -d)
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
# msg_title: el title del ProblemDetails es exactamente ese texto (para mensajes con comillas, que tostring escaparía)
msg_title() { echo "$1" | jq -e --arg m "$2" '.title == $m' >/dev/null || fail "mensaje esperado «$2»: $1"; }
SO=/api/v1/sales-orders
SD=/api/v1/sales-dispatch
TS=$(date +%s)
EMPTY_MSG="Indique al menos una orden."
TOO_MANY_MSG="Se pueden imprimir como máximo 100 documentos a la vez."
RANGE_MSG="La fecha inicial de «Despachados» no puede ser posterior a la final."
SINGLE_MSG='"Un solo correo para todos" solo vale para el canal correo.'
LOT_WAS_ON=""; PTOK=""
cleanup() {
  # si el humo apagó WMS_LOTSERIAL y se cortó a la mitad, lo vuelve a encender
  if [[ "$LOT_WAS_ON" == "off-by-smoke" && -n "$PTOK" ]]; then req PUT /api/v1/modules/WMS_LOTSERIAL '{"isEnabled":true}' "$PTOK" >/dev/null 2>&1 || true; fi
  rm -rf "$TMPD"; }
trap cleanup EXIT

step "login"
TOKEN=$(expect 200 "$(req POST /api/v1/auth/login "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"deviceInfo\":\"smoke-despacho-por-orden\"}")" | jq -r .tokens.accessToken); ok "token"
ME=$(expect 200 "$(req GET /api/v1/me)"); TID=$(echo "$ME" | jq -r .tenantId)
[[ "$TID" =~ ^[0-9]+$ ]] || fail "no se pudo leer la compañía en /me: $ME"; ok "compañía $TID"

step "guarda de correo: nunca contra Brevo"
CH=$(expect 200 "$(req GET /api/v1/notifications/channels)")
EMAIL_CONF=$(echo "$CH" | jq -r '[.[] | select(.channel=="EMAIL")][0].isConfigured // false')
EMAIL_LOCAL=$(echo "$CH" | jq -r '[.[] | select(.channel=="EMAIL")][0].isLocal // false')
if [[ "$EMAIL_CONF" == "true" && "$EMAIL_LOCAL" != "true" ]]; then fail "el API tiene correo real (Brevo): esta prueba no corre así; levante el API sin llave (scripts/api-para-pruebas.ps1)"; fi
ok "sin correo real"

# SALES_ORDERS y WMS_LOTSERIAL los enciende el administrador de la plataforma (con reautenticación). Encenderlos otra vez no hace daño.
PEMAIL="${TEIKEM_PLATFORM_EMAIL:-teikem+support@cerevelo.com}"; PPASS="${TEIKEM_PLATFORM_PASSWORD:-$PASS}"
step "módulos SALES_ORDERS y WMS_LOTSERIAL encendidos"
PT=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$PEMAIL\",\"password\":\"$PPASS\",\"tenantId\":$TID,\"deviceInfo\":\"smoke-despacho-por-orden\"}")" | jq -r .tokens.accessToken)
PTOK=$(expect 200 "$(req POST /api/v1/auth/reauth "{\"password\":\"$PPASS\"}" "$PT")" | jq -r .accessToken)
for m in SALES_ORDERS WMS_LOTSERIAL; do
  expect 200 "$(req PUT /api/v1/modules/$m '{"isEnabled":true}' "$PTOK")" | jq -e --arg m "$m" '.[] | select(.key==$m) | .isEnabled' >/dev/null || fail "encender $m"
done
ok "módulos encendidos"

step "almacén con existencia, producto, cliente con consignatario"
CP=$(expect 200 "$(req POST /api/v1/clients "{\"name\":\"Farmacia Despacho $TS\",\"contract\":{\"startDate\":\"2026-01-01\"}}")" | jq -r .publicId)
LOC=$(expect 200 "$(req POST /api/v1/locations "{\"clientPublicId\":\"$CP\",\"name\":\"Sucursal $TS\",\"locationType\":\"DELIVERY\",\"line1\":\"Calle Humo 1\",\"city\":\"Pueblo $TS\",\"country\":\"PR\"}")" | jq -r .publicId)
W=$(expect 200 "$(req POST /api/v1/warehouses "{\"code\":\"D$TS\",\"name\":\"Despacho $TS\"}")" | jq -r .warehouse.publicId)
ZP=$(expect 200 "$(req POST "/api/v1/warehouses/$W/zones" '{"code":"PCK","name":"Picking","zoneType":"PICKING"}')" | jq -r .id)
BP=$(expect 200 "$(req POST "/api/v1/warehouses/$W/bins" "{\"zoneId\":$ZP,\"code\":\"P-01\"}")" | jq -r .id)
PN=$(expect 200 "$(req POST /api/v1/products "{\"sku\":\"DS$TS\",\"name\":\"Producto despacho $TS\",\"purchaseCost\":2,\"salePrice\":7.25}")" | jq -r .product.publicId)
expect 200 "$(req POST /api/v1/inventory/adjustments "$(jq -cn --arg p "$PN" --arg w "$W" --argjson b "$BP" '{productPublicId:$p,warehousePublicId:$w,binId:$b,quantity:50,reason:"FOUND",notes:"humo despacho por orden"}')")" >/dev/null
ok "almacén $W, producto con 50, cliente $CP"

step "personas: quien recolecta (pickbatches.view, sales.view, warehouse.pick) y quien solo vende (sales.view)"
mkuser() { # NOMBRE_ROL PERMISOS_JSON CORREO NOMBRE -> id
  expect 200 "$(req POST /api/v1/roles "{\"name\":\"$1\",\"permissions\":$2}")" >/dev/null
  expect 200 "$(req POST /api/v1/users "{\"email\":\"$3\",\"fullName\":\"$4\",\"password\":\"$PASS\",\"roles\":[\"$1\"]}")" | jq -r .user.id; }
PICK_EMAIL="recolecta.dsp$TS@teikem.local"; SELL_EMAIL="vende.dsp$TS@teikem.local"
mkuser "Recolecta despacho $TS" '["pickbatches.view","sales.view","warehouse.pick","inventory.view"]' "$PICK_EMAIL" "Recolector Humo $TS" >/dev/null
mkuser "Solo vende despacho $TS" '["sales.view"]' "$SELL_EMAIL" "Vendedor Humo $TS" >/dev/null
TPICK=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$PICK_EMAIL\",\"password\":\"$PASS\",\"deviceInfo\":\"smoke-despacho-por-orden\"}")" | jq -r .tokens.accessToken)
TSELL=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$SELL_EMAIL\",\"password\":\"$PASS\",\"deviceInfo\":\"smoke-despacho-por-orden\"}")" | jq -r .tokens.accessToken)
ok "dos personas"

step "órdenes: A (entrega), B (recogida URGENTE) solicitadas; C en borrador"
draft() { expect 200 "$(req POST $SO "$(jq -cn --arg w "$W" --arg c "$CP" --arg n "$PN" --arg l "$LOC" --arg mode "$1" --argjson u "$2" --argjson q "$3" \
  '{warehousePublicId:$w,clientPublicId:$c,deliveryMode:$mode,isUrgent:$u,lines:[{productPublicId:$n,quantity:$q}]} + (if $mode=="DELIVERY" then {consigneePublicId:$l} else {} end)')")"; }
A=$(draft DELIVERY false 3 | jq -r .publicId); expect 200 "$(req POST "$SO/$A/request" '{}')" >/dev/null
B=$(draft PICKUP true 2 | jq -r .publicId); expect 200 "$(req POST "$SO/$B/request" '{}')" >/dev/null
C=$(draft PICKUP false 1 | jq -r .publicId)
AN=$(expect 200 "$(req GET "$SO/$A")" | jq -r .number); BN=$(expect 200 "$(req GET "$SO/$B")" | jq -r .number); CN=$(expect 200 "$(req GET "$SO/$C")" | jq -r .number)
ok "A $AN, B $BN (urgente), C $CN (borrador)"

step "tablero: urgente primero en «Sale hoy»; buscador; rango al revés 400; 403 sin la entrada de Recolección"
BD=$(expect 200 "$(req GET "$SD/board?warehousePublicId=$W")")
[[ "$(echo "$BD" | jq -r '[.today[].publicId] | join(",")')" == "$B,$A" ]] || fail "hoy: $(echo "$BD" | jq -c '[.today[] | {number,isUrgent,dispatchDay}]')"
echo "$BD" | jq -e '(.later | length) == 0 and (.dispatched.items | length) == 0 and (.companyToday | test("^[0-9]{4}-[0-9]{2}-[0-9]{2}$"))' >/dev/null || fail "tablero: $(echo "$BD" | jq -c '{later, dispatched, companyToday}')"
echo "$BD" | jq -e --arg a "$A" '.today[] | select(.publicId==$a) | .qtyReserved == 3 and .deliveryMode == "DELIVERY" and .dispatchDay == "TODAY" and .dispatchDocumentNumber == null' >/dev/null \
  || fail "fila A: $(echo "$BD" | jq -c --arg a "$A" '.today[] | select(.publicId==$a)')"
echo "$BD" | jq -e --arg c "$C" '[.today[], .later[]] | map(.publicId) | index($c) == null' >/dev/null || fail "el borrador no entra"
[[ "$(expect 200 "$(req GET "$SD/board?warehousePublicId=$W&search=$AN")" | jq -r '[.today[].publicId] | join(",")')" == "$A" ]] || fail "buscador por número"
[[ "$(expect 200 "$(req GET "$SD/board?warehousePublicId=$W&urgentOnly=true")" | jq -r '[.today[].publicId] | join(",")')" == "$B" ]] || fail "solo urgentes"
TODAY=$(echo "$BD" | jq -r .companyToday)
E=$(expect 400 "$(req GET "$SD/board?from=$TODAY&to=2020-01-01")"); msg "$E" "$RANGE_MSG"
echo "$E" | jq -e '.errors.from' >/dev/null || fail "el 400 va en from: $E"
expect 403 "$(req GET "$SD/board" '' "$TSELL")" >/dev/null
expect 200 "$(req GET "$SD/board?warehousePublicId=$W" '' "$TPICK")" | jq -e '.today | length == 2' >/dev/null || fail "quien recolecta ve el tablero"
ok "B, A en hoy; buscador y urgentes; 400 exacto; 403 a quien solo vende"

step "documento de despacho: 400, 422 y el número DSP-##### una sola vez"
E=$(expect 400 "$(req POST "$SD/documents" '{"orderPublicIds":[]}')"); msg "$E" "$EMPTY_MSG"
echo "$E" | jq -e '.errors.orderPublicIds' >/dev/null || fail "el 400 va en orderPublicIds: $E"
MANY=$(jq -cn '{orderPublicIds: [range(1;102) | "00000000-0000-0000-0000-" + ("000000000000" + (tostring))[-12:]]}')
E=$(expect 400 "$(req POST "$SD/documents" "$MANY")"); msg "$E" "$TOO_MANY_MSG"
E=$(expect 422 "$(req POST "$SD/documents" "{\"orderPublicIds\":[\"$C\"]}")"); msg "$E" "La orden $CN no está solicitada: no tiene documento de despacho."
# El total incluye el impuesto de la compañía si un humo anterior dejó una tasa por omisión en la misma base (así corre el CI): se comprueba la suma, no un monto fijo.
D1=$(expect 200 "$(req POST "$SD/documents" "{\"orderPublicIds\":[\"$A\"]}")")
NA=$(echo "$D1" | jq -r '.[0].number'); [[ "$NA" =~ ^DSP-[0-9]{5}$ ]] || fail "número: $NA"
echo "$D1" | jq -e --arg n "$AN" '.[0] | .printCount == 1 and .orderNumber == $n and .deliveryMode == "DELIVERY" and .addressLine1 == "Calle Humo 1" and .lines[0].quantity == 3 and .lines[0].unitPrice == 7.25 and .subtotal == 21.75 and .total == (.subtotal + .taxAmount + .shippingCharge)' >/dev/null \
  || fail "contenido: $(echo "$D1" | jq -c '.[0] | {printCount,orderNumber,deliveryMode,addressLine1,lines,subtotal,taxAmount,shippingCharge,total}')"
D2=$(expect 200 "$(req POST "$SD/documents" "{\"orderPublicIds\":[\"$A\",\"$B\",\"$A\"]}")")
echo "$D2" | jq -e --arg n "$NA" --arg a "$A" --arg b "$B" 'length == 2 and .[0].orderPublicId == $a and .[0].number == $n and .[0].printCount == 2 and .[1].orderPublicId == $b and .[1].number != $n and .[1].printCount == 1 and .[1].deliveryMode == "PICKUP" and .[1].addressLine1 == null' >/dev/null \
  || fail "segunda impresión: $(echo "$D2" | jq -c '[.[] | {orderPublicId,number,printCount,deliveryMode}]')"
expect 200 "$(req GET "$SD/board?warehousePublicId=$W")" | jq -e --arg a "$A" --arg n "$NA" '.today[] | select(.publicId==$a) | .dispatchDocumentNumber == $n and .dispatchDocumentPrintCount == 2' >/dev/null || fail "el tablero muestra el número"
ok "400 vacío y con 101; 422 exacto del borrador; $NA asignado una vez (2 impresiones); B con su propio número y «Recoge»"

step "una orden recolectada pasa a «Despachados»"
LINES=$(expect 200 "$(req GET "$SO/$A")" | jq -c '{lines: [.lines[] | select(.qtyReserved > 0) | {lineId: .id, quantity: .qtyReserved}]}')
expect 200 "$(req POST "$SO/$A/dispatch" "$LINES")" >/dev/null
BD=$(expect 200 "$(req GET "$SD/board?warehousePublicId=$W")")
echo "$BD" | jq -e --arg a "$A" '[.today[], .later[]] | map(.publicId) | index($a) == null' >/dev/null || fail "A ya no está por despachar"
echo "$BD" | jq -e --arg a "$A" '.dispatched.total == 1 and .dispatched.items[0].publicId == $a and .dispatched.items[0].status == "SHIPPED" and (.dispatched.items[0].pickBatchNumbers | length) == 1' >/dev/null \
  || fail "despachados: $(echo "$BD" | jq -c '.dispatched')"
ok "A en «Despachados» con su recolección"

step "aviso al almacén: campana a quien recolecta, reglas administradas y ningún correo"
RULES=$(expect 200 "$(req GET /api/v1/notifications/rules)")
echo "$RULES" | jq -e '[.[] | select(.eventCode=="SALES_ORDER_TO_DISPATCH" and (.name|startswith("Almacén: orden nueva (campana)")))][0] | .isActive == true and ([.channels[] | select(.isEnabled) | .channel] == ["APP"]) and ([.recipients[].value] | index("WAREHOUSE_STAFF") != null)' >/dev/null \
  || fail "regla de la campana: $(echo "$RULES" | jq -c '[.[] | select(.eventCode=="SALES_ORDER_TO_DISPATCH")]')"
echo "$RULES" | jq -e '[.[] | select(.eventCode=="SALES_ORDER_TO_DISPATCH" and (.name|startswith("Almacén: orden nueva (correo al grupo)")))][0] | .isActive == false and ([.channels[] | select(.channel=="EMAIL")][0].singleMessage == true)' >/dev/null \
  || fail "regla del correo al grupo: $(echo "$RULES" | jq -c '[.[] | select(.eventCode=="SALES_ORDER_TO_DISPATCH")]')"
FOUND=""
for _ in $(seq 1 25); do
  IN=$(expect 200 "$(req GET "/api/v1/inbox?take=50" '' "$TPICK")")
  if echo "$IN" | jq -e --arg n "$AN" '[.items[] | select(.eventCode=="SALES_ORDER_TO_DISPATCH" and (.title|contains($n)))] | length == 1' >/dev/null; then FOUND=1; break; fi
  sleep 2
done
[[ -n "$FOUND" ]] || fail "la campana de quien recolecta no recibió el aviso de $AN: $(echo "$IN" | jq -c '[.items[] | {eventCode,title}]')"
expect 200 "$(req GET "/api/v1/inbox?take=50" '' "$TSELL")" | jq -e '[.items[] | select(.eventCode=="SALES_ORDER_TO_DISPATCH")] | length == 0' >/dev/null || fail "quien solo vende no lo recibe"
LOGE=$(expect 200 "$(req GET "/api/v1/notifications/log?eventCode=SALES_ORDER_TO_DISPATCH&channel=EMAIL&take=200")")
echo "$LOGE" | jq -e '.total == 0' >/dev/null || fail "no debe haber renglones de correo del aviso: $(echo "$LOGE" | jq -c '.items[:3]')"
BELL=$(echo "$RULES" | jq -r '[.[] | select(.eventCode=="SALES_ORDER_TO_DISPATCH" and (.name|startswith("Almacén: orden nueva (campana)")))][0].publicId')
E=$(expect 400 "$(req PATCH /api/v1/notifications/rules/$BELL '{"channels":[{"channel":"APP","singleMessage":true}]}')"); msg_title "$E" "$SINGLE_MSG"
ok "campana con el aviso de $AN (y no a quien solo vende); campana activa y correo al grupo apagado; 0 renglones de correo; 400 exacto de «Un solo correo para todos»"

step "sin el módulo WMS_LOTSERIAL el tablero no existe para la compañía (403)"
R=$(req PUT /api/v1/modules/WMS_LOTSERIAL '{"isEnabled":false}' "$PTOK"); RC=$(echo "$R" | tail -n1)
if [[ "$RC" == "200" ]]; then
  LOT_WAS_ON="off-by-smoke"
  E=$(expect 403 "$(req GET "$SD/board")"); echo "$E" | jq -e '.title' >/dev/null || fail "403 sin cuerpo: $E"
  expect 200 "$(req PUT /api/v1/modules/WMS_LOTSERIAL '{"isEnabled":true}' "$PTOK")" >/dev/null; LOT_WAS_ON=""
  ok "403 con WMS_LOTSERIAL apagado; encendido otra vez"
else
  ok "omitido: WMS_LOTSERIAL no se puede apagar en esta compañía ($RC)"
fi

printf '\n\033[1;32mHumo del despacho por orden: tablero, documento de despacho y aviso al almacén (Lote 264): todo bien.\033[0m\n'
