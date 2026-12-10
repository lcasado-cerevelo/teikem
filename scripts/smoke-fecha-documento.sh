#!/usr/bin/env bash
# Prueba de humo de la fecha del documento en el recibo y en la orden de compra (Lote 269) contra un API levantado:
#  1. orden de compra con orderDate = ayer → 200 y la ficha dice ayer; con orderDate = mañana → 400 con el mensaje exacto;
#  2. PATCH de orderDate en borrador → 200 (ya no es «no se puede cambiar»), futura → 400, «Quitar fecha esperada» (clearExpectedDate);
#  3. recibo contra la orden con receivedDate = ayer y confirm = true → 200: receivedDate/isBackdated/confirmedAtUtc en la ficha, el Kárdex del día de ayer trae el
#     movimiento (effectiveAtUtc ≠ createdAtUtc) y la conciliación del producto queda en 0;
#  4. contabilización de compras (CMP) de ayer generada y aceptada → otro recibo con receivedDate = ayer da 422 con el mensaje exacto; cancelada, pasa;
#  5. receiptBackdateDays en los ajustes (400 fuera de 0..365) y receivedDate = hoy − (N + 1) con una persona SIN warehouse.receive_backdate → 422; con el permiso, 200;
#     futura → 400 y de hace más de 365 días → 400.
# Cada mensaje de error se compara con el texto exacto.
# NUNCA contra Brevo ni correo real: se NIEGA a correr si el canal EMAIL está configurado y no es local (buzón). Solo contra un API en Development, nunca contra TEST ni producción:
# crea datos con el sufijo $TS (almacén, proveedor, producto, roles, usuarios, órdenes, recibos y una corrida cancelada) y no los borra; al final deja receiptBackdateDays en 7.
# Requiere: curl, jq. Uso: scripts/smoke-fecha-documento.sh [base_url]   (API de pruebas: scripts/api-para-pruebas.ps1, con Auth__Onboarding__Enabled=false)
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

step "login"
TOKEN=$(expect 200 "$(req POST /api/v1/auth/login "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"deviceInfo\":\"smoke-fecha-documento\"}")" | jq -r .tokens.accessToken); ok "token"
TID=$(expect 200 "$(req GET /api/v1/me)" | jq -r .tenantId)

step "guarda de correo: nunca contra Brevo"
CH=$(expect 200 "$(req GET /api/v1/notifications/channels)")
EMAIL_CONF=$(echo "$CH" | jq -r '[.[] | select(.channel=="EMAIL")][0].isConfigured // false')
EMAIL_LOCAL=$(echo "$CH" | jq -r '[.[] | select(.channel=="EMAIL")][0].isLocal // false')
if [[ "$EMAIL_CONF" == "true" && "$EMAIL_LOCAL" != "true" ]]; then fail "el API tiene correo real (Brevo): esta prueba no corre así; levante el API sin llave (scripts/api-para-pruebas.ps1)"; fi
ok "sin correo real"

# Los días de la compañía: «hoy» en su zona horaria (Ajustes → Región)
ZONE=$(expect 200 "$(req GET /api/v1/tenant/settings)" | jq -r '.timeZoneId // empty'); ZONE=${ZONE:-America/Puerto_Rico}
day() { TZ="$ZONE" date -d "$1" +%Y-%m-%d; }
TODAY=$(day today); YESTERDAY=$(day yesterday); TOMORROW=$(day tomorrow); TWO_AGO=$(day '2 days ago')
ok "zona $ZONE: hoy $TODAY, ayer $YESTERDAY"

# Los módulos (WMS_LOTSERIAL, PURCHASING) los enciende solo el administrador de la plataforma, con reautenticación. Encender uno que ya está encendido no hace daño.
PEMAIL="${TEIKEM_PLATFORM_EMAIL:-teikem+support@cerevelo.com}"; PPASS="${TEIKEM_PLATFORM_PASSWORD:-$PASS}"
platform_token() {
  local t; t=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$PEMAIL\",\"password\":\"$PPASS\",\"tenantId\":$1,\"deviceInfo\":\"smoke-fecha-documento\"}")" | jq -r .tokens.accessToken)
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

step "almacén con una posición de picking, proveedor y producto propio"
W=$(expect 200 "$(req POST /api/v1/warehouses "{\"code\":\"F$TS\",\"name\":\"Fecha $TS\"}")" | jq -r .warehouse.publicId)
ZP=$(expect 200 "$(req POST "/api/v1/warehouses/$W/zones" '{"code":"PCK","name":"Picking","zoneType":"PICKING"}')" | jq -r .id)
B1=$(expect 200 "$(req POST "/api/v1/warehouses/$W/bins" "{\"zoneId\":$ZP,\"code\":\"P-01\"}")" | jq -r .id)
P=$(expect 200 "$(req POST /api/v1/products "{\"sku\":\"FD$TS\",\"name\":\"Producto fecha $TS\",\"purchaseCost\":2}")" | jq -r .product.publicId)
SUP=$(expect 200 "$(req POST /api/v1/suppliers "{\"name\":\"Proveedor fecha $TS\"}")" | jq -r .id); ok "W=$W P-01=$B1"

step "1. orden de compra con fecha de ayer; mañana → 400"
po_body() { jq -cn --argjson s "$SUP" --arg w "$W" --arg p "$P" --arg d "$1" '{supplierId:$s,warehousePublicId:$w,orderDate:$d,lines:[{productPublicId:$p,qtyOrdered:10,unitCost:2}]}'; }
PO=$(expect 200 "$(req POST /api/v1/purchase-orders "$(po_body "$YESTERDAY")")")
POID=$(echo "$PO" | jq -r .publicId)
[[ "$(expect 200 "$(req GET "/api/v1/purchase-orders/$POID")" | jq -r .orderDate)" == "$YESTERDAY" ]] || fail "la ficha no dice ayer"
E=$(expect 400 "$(req POST /api/v1/purchase-orders "$(po_body "$TOMORROW")")"); msg "$E" "La fecha de la orden no puede ser posterior a hoy."
echo "$E" | jq -e '.errors.orderDate' >/dev/null || fail "el 400 va en orderDate: $E"
ok "200 con $YESTERDAY; 400 «La fecha de la orden no puede ser posterior a hoy.»"

step "2. PATCH de la fecha en borrador; futura 400; quitar la esperada"
X=$(expect 200 "$(req PATCH "/api/v1/purchase-orders/$POID" "{\"orderDate\":\"$TWO_AGO\",\"expectedDate\":\"$TODAY\"}")")
echo "$X" | jq -e --arg d "$TWO_AGO" --arg e "$TODAY" '.orderDate==$d and .expectedDate==$e' >/dev/null || fail "PATCH orderDate: $X"
E=$(expect 400 "$(req PATCH "/api/v1/purchase-orders/$POID" "{\"orderDate\":\"$TOMORROW\"}")"); msg "$E" "La fecha de la orden no puede ser posterior a hoy."
X=$(expect 200 "$(req PATCH "/api/v1/purchase-orders/$POID" "{\"orderDate\":\"$YESTERDAY\",\"clearExpectedDate\":true}")")
echo "$X" | jq -e --arg d "$YESTERDAY" '.orderDate==$d and .expectedDate==null' >/dev/null || fail "quitar la esperada: $X"
expect 200 "$(req POST "/api/v1/purchase-orders/$POID/send" '{}')" | jq -e '.statusCode=="SENT"' >/dev/null || fail "enviar la orden"
ok "PATCH 200, futura 400, esperada quitada, enviada"

step "3. recibo contra la orden con fecha de ayer: Kárdex de ayer y conciliación en 0"
R=$(expect 200 "$(req POST /api/v1/receipts "$(jq -cn --arg o "$POID" --arg p "$P" --argjson b "$B1" --arg d "$YESTERDAY" \
  '{purchaseOrderPublicId:$o,receivingMode:"DIRECT",confirm:true,receivedDate:$d,lines:[{productPublicId:$p,receivedQty:10,targetBinId:$b}]}')")")
echo "$R" | jq -e --arg d "$YESTERDAY" '.header.receivedDate==$d and .header.isBackdated==true and .header.confirmedAtUtc!=null and .header.statusCode=="PUTAWAY"' >/dev/null \
  || fail "ficha del recibo: $(echo "$R" | jq -c '.header | {receivedDate,isBackdated,confirmedAtUtc,receivedAtUtc,statusCode}')"
K=$(expect 200 "$(req GET "/api/v1/inventory/transactions?from=$YESTERDAY&to=$YESTERDAY&productPublicIds=$P")")
echo "$K" | jq -e '.total==1 and .items[0].effectiveAtUtc!=.items[0].createdAtUtc' >/dev/null || fail "Kárdex de ayer: $(echo "$K" | jq -c '{total, items: [.items[] | {effectiveAtUtc, createdAtUtc}]}')"
[[ "$(expect 200 "$(req GET "/api/v1/inventory/transactions?from=$TODAY&to=$TODAY&productPublicIds=$P")" | jq -r .total)" == "0" ]] || fail "el movimiento no debe salir hoy"
REC=$(expect 200 "$(req GET "/api/v1/inventory/reconciliation?productPublicId=$P")"); echo "$REC" | jq -e '(.mismatches|length)==0' >/dev/null || fail "conciliación: $REC"
ok "recibo $(echo "$R" | jq -r .header.number) con fecha $YESTERDAY; Kárdex de ayer 1, de hoy 0; conciliación 0"

blind() { # FECHA [TOKEN] [CONFIRM]
  req POST /api/v1/receipts "$(jq -cn --arg w "$W" --arg p "$P" --argjson b "$B1" --arg d "$1" --argjson c "${3:-true}" \
    '{warehousePublicId:$w,type:"BLIND",receivingMode:"DIRECT",confirm:$c,receivedDate:$d,lines:[{productPublicId:$p,receivedQty:1,targetBinId:$b}]}')" "${2:-$TOKEN}"; }

step "4. contabilización de compras de ayer aceptada → 422; cancelada → pasa"
RUN=$(expect 200 "$(req POST /api/v1/purchase-accounting "{\"periodStart\":\"$YESTERDAY\",\"periodEnd\":\"$YESTERDAY\",\"note\":\"humo $TS\"}")")
RUNID=$(echo "$RUN" | jq -r .publicId); RUNNO=$(echo "$RUN" | jq -r .number)
expect 200 "$(req POST "/api/v1/purchase-accounting/$RUNID/accept" '{}')" | jq -e '.statusCode=="ACCEPTED"' >/dev/null || fail "aceptar la corrida"
E=$(expect 422 "$(blind "$YESTERDAY")")
msg "$E" "La fecha $YESTERDAY cae en la contabilización de compras $RUNNO ($YESTERDAY a $YESTERDAY), que está aceptada. Use una fecha posterior o cancele esa corrida."
expect 200 "$(blind "$TODAY")" >/dev/null   # hoy no se revisa (como siempre)
expect 200 "$(req POST "/api/v1/purchase-accounting/$RUNID/cancel" '{"comment":"humo"}')" | jq -e '.statusCode=="CANCELLED"' >/dev/null || fail "cancelar la corrida"
expect 200 "$(blind "$YESTERDAY")" | jq -e '.header.isBackdated==true' >/dev/null || fail "con la corrida cancelada debe pasar"
ok "422 con $RUNNO aceptada; hoy pasa; cancelada pasa"

step "5. límite de la compañía: ajuste, sin permiso 422 y con permiso 200; futura y más de 365 días 400"
for bad in -1 366; do
  E=$(expect 400 "$(req PUT /api/v1/tenant/settings "{\"receiptBackdateDays\":$bad}")"); msg "$E" "Los días hacia atrás para registrar recibos deben estar entre 0 y 365."
done
N=$(expect 200 "$(req PUT /api/v1/tenant/settings '{"receiptBackdateDays":3}')" | jq -r .receiptBackdateDays); [[ "$N" == "3" ]] || fail "guardar 3"
LIMIT_DAY=$(day "$((N + 1)) days ago"); EARLIEST=$(day "$N days ago")
RN="Recibe $TS"; RB="Recibe con fecha $TS"
expect 200 "$(req POST /api/v1/roles "{\"name\":\"$RN\",\"permissions\":[\"receipts.view\",\"warehouse.receive\",\"inventory.view\"]}")" >/dev/null
expect 200 "$(req POST /api/v1/roles "{\"name\":\"$RB\",\"permissions\":[\"receipts.view\",\"warehouse.receive\",\"inventory.view\",\"warehouse.receive_backdate\"]}")" >/dev/null
NEMAIL="recibe$TS@teikem.local"; BEMAIL="recibefecha$TS@teikem.local"; UPASS="Clave-Del-Recibo-269"
expect 200 "$(req POST /api/v1/users "{\"email\":\"$NEMAIL\",\"fullName\":\"Recibe $TS\",\"password\":\"$UPASS\",\"roles\":[\"$RN\"]}")" >/dev/null
expect 200 "$(req POST /api/v1/users "{\"email\":\"$BEMAIL\",\"fullName\":\"Recibe con fecha $TS\",\"password\":\"$UPASS\",\"roles\":[\"$RB\"]}")" >/dev/null
TN=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$NEMAIL\",\"password\":\"$UPASS\",\"deviceInfo\":\"smoke-fecha-documento\"}")" | jq -r .tokens.accessToken)
TB=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$BEMAIL\",\"password\":\"$UPASS\",\"deviceInfo\":\"smoke-fecha-documento\"}")" | jq -r .tokens.accessToken)
E=$(expect 422 "$(blind "$LIMIT_DAY" "$TN" false)")
msg "$E" "La compañía permite registrar recibos de hasta $N días atrás (desde el $EARLIEST). Para una fecha anterior, pídaselo a quien tenga el permiso «Recibir con fecha anterior al límite»."
expect 200 "$(blind "$EARLIEST" "$TN" false)" | jq -e --arg d "$EARLIEST" '.header.receivedDate==$d' >/dev/null || fail "dentro del límite debe pasar"
expect 200 "$(blind "$LIMIT_DAY" "$TB")" | jq -e --arg d "$LIMIT_DAY" '.header.receivedDate==$d and .header.isBackdated==true' >/dev/null || fail "con el permiso debe pasar"
E=$(expect 400 "$(blind "$TOMORROW" "$TB" false)"); msg "$E" "La fecha de recepción no puede ser posterior a hoy ($TODAY)."
echo "$E" | jq -e '.errors.receivedDate' >/dev/null || fail "el 400 va en receivedDate: $E"
E=$(expect 400 "$(blind "$(day '366 days ago')" "$TB" false)"); msg "$E" "La fecha de recepción no puede ser de hace más de 365 días."
expect 200 "$(req PUT /api/v1/tenant/settings '{"receiptBackdateDays":7}')" >/dev/null
ok "400 fuera de 0..365; sin permiso 422 a $((N + 1)) días; dentro del límite 200; con permiso 200; futura 400; 366 días 400"

printf '\n\033[1;32mSMOKE FECHA DEL DOCUMENTO OK\033[0m\n'
