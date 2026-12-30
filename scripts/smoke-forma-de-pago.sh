#!/usr/bin/env bash
# Prueba de humo de la forma de pago de una orden de venta (Lote 260, con la regla del Lote 271: sin sales.payment.loosen queda BLOQUEADA a la del perfil del
# cliente, ni más flexible ni más estricta; con el permiso, cualquier forma distinta pide un motivo) contra un API levantado:
# el permiso sales.payment.loosen en el catálogo, el catálogo del asistente (GET /sales-orders/catalog?clientPublicId=) con la lista corta (allowedPaymentOptions: solo la del cliente),
# la completa (paymentOptions, con isLooser = distinta de la del cliente) y canLoosenPayment, el vendedor sin el permiso (403 «Falta el permiso 'sales.payment.loosen'.» con la explicación en
# errors.paymentMethod) tanto al aflojar como al endurecer y que sí puede dejar la del cliente, el supervisor con el permiso (sin motivo 400 «Indique el motivo…» en paymentChangeNote, también al endurecer; con motivo se guarda y
# sale paymentLoosened), la forma que no cambia no se vuelve a revisar al solicitar, la modificación de una orden solicitada (Lote 249) con la misma regla y un
# cliente que no existe (404). Cada mensaje se compara con el texto exacto (X-Lang: es).
# NUNCA contra Brevo ni correo real: se NIEGA a correr si el canal EMAIL está configurado y no es local (buzón). No verifica correos. Solo contra un API en
# Development, nunca contra TEST ni producción: crea datos con el sufijo $TS (roles, usuarios, cliente, almacén, producto, órdenes) y no los borra.
# Requiere: curl, jq. Uso: scripts/smoke-forma-de-pago.sh [base_url]   (API de pruebas: scripts/api-para-pruebas.ps1, con Auth__Onboarding__Enabled=false)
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
SO=/api/v1/sales-orders
WHY="Cliente de 10 años, siempre paga a tiempo"
NOTE_REQUIRED="Indique el motivo de la forma de pago distinta de la del cliente."
# differs FORMA: la explicación del 403 para el cliente de esta prueba (NET30 = «30 días»)
differs() { printf '%s' "La forma de pago $1 es distinta de la del cliente (30 días): solo quien tiene el permiso «Cambiar términos de pago» (sales.payment.loosen) puede cambiarla, con un motivo."; }

step "login"
TOKEN=$(expect 200 "$(req POST /api/v1/auth/login "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"deviceInfo\":\"smoke-forma-de-pago\"}")" | jq -r .tokens.accessToken); ok "token"
ME=$(expect 200 "$(req GET /api/v1/me)"); TID=$(echo "$ME" | jq -r .tenantId)

step "guarda de correo: nunca contra Brevo"
CH=$(expect 200 "$(req GET /api/v1/notifications/channels)")
EMAIL_CONF=$(echo "$CH" | jq -r '[.[] | select(.channel=="EMAIL")][0].isConfigured // false')
EMAIL_LOCAL=$(echo "$CH" | jq -r '[.[] | select(.channel=="EMAIL")][0].isLocal // false')
if [[ "$EMAIL_CONF" == "true" && "$EMAIL_LOCAL" != "true" ]]; then fail "el API tiene correo real (Brevo): esta prueba no corre así; levante el API sin llave (scripts/api-para-pruebas.ps1)"; fi
ok "sin correo real"

# SALES_ORDERS viene apagado en una base recién creada y solo el administrador de la plataforma lo enciende (con reautenticación). Encenderlo otra vez no hace daño.
PEMAIL="${TEIKEM_PLATFORM_EMAIL:-teikem+support@cerevelo.com}"; PPASS="${TEIKEM_PLATFORM_PASSWORD:-$PASS}"
step "módulo SALES_ORDERS encendido"
PT=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$PEMAIL\",\"password\":\"$PPASS\",\"tenantId\":$TID,\"deviceInfo\":\"smoke-forma-de-pago\"}")" | jq -r .tokens.accessToken)
PTOK=$(expect 200 "$(req POST /api/v1/auth/reauth "{\"password\":\"$PPASS\"}" "$PT")" | jq -r .accessToken)
expect 200 "$(req PUT /api/v1/modules/SALES_ORDERS '{"isEnabled":true}' "$PTOK")" | jq -e '.[] | select(.key=="SALES_ORDERS") | .isEnabled' >/dev/null || fail "encender SALES_ORDERS"
ok "SALES_ORDERS encendido"

step "el permiso sales.payment.loosen existe (BILLING)"
expect 200 "$(req GET /api/v1/permissions)" | jq -e '.[] | select(.code=="sales.payment.loosen" and .category=="BILLING")' >/dev/null || fail "falta sales.payment.loosen en el catálogo"
ok "en el catálogo de permisos"

step "vendedor (sin el permiso) y supervisora (con él)"
RS="Ventas $TS"; RB="Supervisión $TS"
# la supervisora lleva sales.viewall, como la plantilla SalesSupervisor: desde el 2026-12-15, sin él la lista solo trae las órdenes propias y aquí las captura el vendedor
# 2026-12-30: y sales.editothers, porque cambia las órdenes que captura el vendedor (firmando cada una con su contraseña: edit-signature)
expect 200 "$(req POST /api/v1/roles "{\"name\":\"$RS\",\"permissions\":[\"sales.view\",\"sales.create\",\"sales.modify\"]}")" >/dev/null
expect 200 "$(req POST /api/v1/roles "{\"name\":\"$RB\",\"permissions\":[\"sales.view\",\"sales.create\",\"sales.modify\",\"sales.payment.loosen\",\"sales.viewall\",\"sales.editothers\"]}")" >/dev/null
SEMAIL="vendedor$TS@teikem.local"; BEMAIL="supervisora$TS@teikem.local"
expect 200 "$(req POST /api/v1/users "{\"email\":\"$SEMAIL\",\"fullName\":\"Vendedor $TS\",\"password\":\"$PASS\",\"roles\":[\"$RS\"]}")" >/dev/null
expect 200 "$(req POST /api/v1/users "{\"email\":\"$BEMAIL\",\"fullName\":\"Supervisora $TS\",\"password\":\"$PASS\",\"roles\":[\"$RB\"]}")" >/dev/null
TS1=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$SEMAIL\",\"password\":\"$PASS\",\"deviceInfo\":\"smoke-forma-de-pago\"}")" | jq -r .tokens.accessToken)
TB1=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$BEMAIL\",\"password\":\"$PASS\",\"deviceInfo\":\"smoke-forma-de-pago\"}")" | jq -r .tokens.accessToken)
ok "vendedor y supervisora"

step "cliente con término NET30, almacén, producto con existencia"
C=$(expect 200 "$(req POST /api/v1/clients "{\"name\":\"Farmacia Pago $TS\",\"paymentTerm\":\"NET30\",\"contract\":{\"startDate\":\"2026-01-01\"}}")")
CP=$(echo "$C" | jq -r .publicId)
W=$(expect 200 "$(req POST /api/v1/warehouses "{\"code\":\"P$TS\",\"name\":\"Pago $TS\"}")" | jq -r .warehouse.publicId)
ZP=$(expect 200 "$(req POST "/api/v1/warehouses/$W/zones" '{"code":"PCK","name":"Picking","zoneType":"PICKING"}')" | jq -r .id)
BP=$(expect 200 "$(req POST "/api/v1/warehouses/$W/bins" "{\"zoneId\":$ZP,\"code\":\"P-01\"}")" | jq -r .id)
PN=$(expect 200 "$(req POST /api/v1/products "{\"sku\":\"FP$TS\",\"name\":\"Producto pago $TS\",\"purchaseCost\":2,\"salePrice\":7}")" | jq -r .product.publicId)
expect 200 "$(req POST /api/v1/inventory/adjustments "$(jq -cn --arg p "$PN" --arg w "$W" --argjson b "$BP" '{productPublicId:$p,warehousePublicId:$w,binId:$b,quantity:50,reason:"FOUND",notes:"humo forma de pago"}')")" >/dev/null
ok "cliente $CP"

step "catálogo del asistente: lista corta (solo la del cliente), completa y si puede cambiarla"
CAT=$(expect 200 "$(req GET "$SO/catalog?clientPublicId=$CP" '' "$TS1")")
[[ "$(echo "$CAT" | jq -r '.clientPaymentTerm')" == "NET30" ]] || fail "clientPaymentTerm: $(echo "$CAT" | jq -c '.clientPaymentTerm')"
[[ "$(echo "$CAT" | jq -r '[.allowedPaymentOptions[] | (.method + " " + (.term // ""))] | join(",")')" == "CREDIT NET30" ]] \
  || fail "allowedPaymentOptions: $(echo "$CAT" | jq -c '.allowedPaymentOptions')"
[[ "$(echo "$CAT" | jq -r '[.allowedPaymentOptions[] | select(.isPrefill) | .term] | join(",")')" == "NET30" ]] || fail "la prellenada debe ser NET30"
[[ "$(echo "$CAT" | jq -r '[.paymentOptions[] | select(.isLooser) | (.term // .method)] | join(",")')" == "COD_CHECK,COD_CASH,COD_ACH,NET15,NET20,NET45,NET60,PK_BY_REP,CONSIGNMENT" ]] \
  || fail "paymentOptions isLooser: $(echo "$CAT" | jq -c '.paymentOptions')"
[[ "$(echo "$CAT" | jq -r '[.paymentOptions[] | select(.isLooser | not) | (.method + " " + (.term // ""))] | join(",")')" == "CREDIT NET30" ]] \
  || fail "en paymentOptions solo la del cliente va sin isLooser: $(echo "$CAT" | jq -c '.paymentOptions')"
[[ "$(echo "$CAT" | jq -r '.canLoosenPayment')" == "false" ]] || fail "el vendedor no puede cambiar la forma de pago"
[[ "$(expect 200 "$(req GET "$SO/catalog?clientPublicId=$CP" '' "$TB1")" | jq -r '.canLoosenPayment')" == "true" ]] || fail "la supervisora sí puede cambiar la forma de pago"
NF=$(expect 404 "$(req GET "$SO/catalog?clientPublicId=00000000-0000-0000-0000-000000000001" '' "$TB1")"); msg "$NF" "Cliente no encontrado."
ok "1 permitida (la del cliente, prellenada NET30), 9 distintas; canLoosenPayment false / true; cliente ajeno 404"

step "borrador del vendedor: aflojar 403, endurecer 403, la del cliente sí"
D=$(expect 200 "$(req POST $SO "$(jq -cn --arg w "$W" --arg c "$CP" --arg n "$PN" '{warehousePublicId:$w,clientPublicId:$c,lines:[{productPublicId:$n,quantity:2}]}')" "$TS1")")
DID=$(echo "$D" | jq -r .publicId)
[[ "$(echo "$D" | jq -r '.terms.paymentMethod + " " + .terms.paymentTerm')" == "CREDIT NET30" ]] || fail "prellenada con la del cliente: $(echo "$D" | jq -c .terms)"
E=$(expect 403 "$(req PATCH "$SO/$DID" '{"paymentMethod":"CREDIT","paymentTerm":"NET45"}' "$TS1")")
msg "$E" "Falta el permiso 'sales.payment.loosen'."
[[ "$(echo "$E" | jq -r '.errors.paymentMethod[0]')" == "$(differs "Crédito (45 días)")" ]] \
  || fail "explicación en errors.paymentMethod: $E"
expect 403 "$(req PATCH "$SO/$DID" '{"paymentMethod":"CONSIGNMENT"}' "$TS1")" >/dev/null
# Lote 271: una forma más estricta que la del cliente tampoco se puede escoger sin el permiso
H=$(expect 403 "$(req PATCH "$SO/$DID" '{"paymentMethod":"CREDIT","paymentTerm":"NET15"}' "$TS1")"); msg "$H" "Falta el permiso 'sales.payment.loosen'."
[[ "$(echo "$H" | jq -r '.errors.paymentMethod[0]')" == "$(differs "Crédito (15 días)")" ]] || fail "explicación al endurecer a NET15: $H"
H=$(expect 403 "$(req PATCH "$SO/$DID" '{"paymentMethod":"COD_CHECK"}' "$TS1")"); msg "$H" "Falta el permiso 'sales.payment.loosen'."
[[ "$(echo "$H" | jq -r '.errors.paymentMethod[0]')" == "$(differs "Contra entrega: cheque")" ]] || fail "explicación al endurecer a contra entrega: $H"
H=$(expect 200 "$(req PATCH "$SO/$DID" '{"paymentMethod":"CREDIT","paymentTerm":"NET30"}' "$TS1")")
[[ "$(echo "$H" | jq -r '.terms.paymentMethod + " " + .terms.paymentTerm + " " + (.terms.paymentLoosened|tostring)')" == "CREDIT NET30 false" ]] || fail "la del cliente: $(echo "$H" | jq -c .terms)"
ok "403 con explicación al aflojar (NET45, consignación) y al endurecer (NET15, contra entrega); NET30 sí"

step "la orden de otro vendedor: 403 edit_signature_required hasta firmar con la contraseña"
sign() { expect 200 "$(req POST "$SO/$1/edit-signature" "$(jq -cn --arg p "$PASS" '{password:$p}')" "$TB1")" | jq -e '.expiresAtUtc != null' >/dev/null || fail "firmar la edición de $1"; }
E=$(expect 403 "$(req PATCH "$SO/$DID" '{"notes":"x"}' "$TB1")"); msg "$E" "Firme con su contraseña para editar la orden de otro vendedor."
[[ "$(echo "$E" | jq -r .code)" == "edit_signature_required" ]] || fail "código de la firma: $E"
E=$(expect 400 "$(req POST "$SO/$DID/edit-signature" '{"password":"equivocada"}' "$TB1")"); msg "$E" "Contraseña incorrecta."
sign "$DID"
expect 200 "$(req GET "$SO/$DID" '' "$TB1")" | jq -e '.isOtherSellersOrder == true and .canEditOthers == true and .editSignatureValidUntilUtc != null' >/dev/null || fail "la ficha dice que está firmada"
ok "sin firma 403, contraseña equivocada 400, firmada"

step "la supervisora: sin motivo 400, con motivo se guarda"
E2=$(expect 400 "$(req PATCH "$SO/$DID" '{"paymentMethod":"CREDIT","paymentTerm":"NET60"}' "$TB1")")
msg "$E2" "$NOTE_REQUIRED"
echo "$E2" | jq -e '.errors.paymentChangeNote' >/dev/null || fail "el 400 va en paymentChangeNote: $E2"
# Lote 271: con el permiso, endurecer también pide el motivo
E2=$(expect 400 "$(req PATCH "$SO/$DID" '{"paymentMethod":"CREDIT","paymentTerm":"NET15"}' "$TB1")"); msg "$E2" "$NOTE_REQUIRED"
L=$(expect 200 "$(req PATCH "$SO/$DID" "$(jq -cn --arg m "$WHY" '{paymentMethod:"CREDIT",paymentTerm:"NET60",paymentChangeNote:$m}')" "$TB1")")
[[ "$(echo "$L" | jq -r '.terms.paymentTerm + "|" + (.terms.paymentLoosened|tostring) + "|" + .terms.paymentChangeNote')" == "NET60|true|$WHY" ]] || fail "cambiar con motivo: $(echo "$L" | jq -c .terms)"
ok "400 sin motivo (NET60 y NET15); con motivo paymentLoosened=true y paymentChangeNote guardado"

step "la forma que no cambia no se revisa: el vendedor edita y solicita"
N=$(expect 200 "$(req PATCH "$SO/$DID" '{"notes":"Entregar en la tarde","paymentMethod":"CREDIT","paymentTerm":"NET60"}' "$TS1")")
[[ "$(echo "$N" | jq -r '.terms.paymentChangeNote')" == "$WHY" ]] || fail "el motivo se conserva: $(echo "$N" | jq -c .terms)"
R=$(expect 200 "$(req POST "$SO/$DID/request" '' "$TS1")")
[[ "$(echo "$R" | jq -r '.status + " " + .terms.paymentTerm')" == "REQUESTED NET60" ]] || fail "solicitar: $(echo "$R" | jq -c '{status,terms}')"
expect 200 "$(req GET "$SO?q=$(echo "$R" | jq -r .number)" '' "$TB1")" | jq -e '.items[0].paymentLoosened == true' >/dev/null || fail "la lista marca paymentLoosened"
ok "solicitada con NET60 (autorizada antes); la lista la marca"

step "modificación de la orden solicitada (Lote 249): misma regla"
O=$(expect 200 "$(req POST $SO "$(jq -cn --arg w "$W" --arg c "$CP" --arg n "$PN" '{warehousePublicId:$w,clientPublicId:$c,lines:[{productPublicId:$n,quantity:1}]}')" "$TS1")")
OID=$(echo "$O" | jq -r .publicId)
expect 200 "$(req POST "$SO/$OID/request" '' "$TS1")" >/dev/null
chg() { jq -cn --arg m "$1" --arg t "$2" --arg note "$3" '{authorizedByName:"María López",authorizedByTitle:"Compras",authorizationChannel:"PHONE",reason:"El cliente pidió el cambio por teléfono.",
  terms:({paymentMethod:$m,paymentTerm:$t} + (if $note == "" then {} else {paymentChangeNote:$note} end))}'; }
PV=$(expect 200 "$(req POST "$SO/$OID/changes/preview" "$(chg CREDIT NET45 "")" "$TS1")")
echo "$PV" | jq -e --arg m "$(differs "Crédito (45 días)")" '.blockers | any(. == $m)' >/dev/null || fail "vista previa con el bloqueo: $(echo "$PV" | jq -c .blockers)"
E3=$(expect 403 "$(req POST "$SO/$OID/changes" "$(chg CREDIT NET45 "")" "$TS1")"); msg "$E3" "Falta el permiso 'sales.payment.loosen'."
sign "$OID"   # la firma vale por orden: esta es otra
E4=$(expect 400 "$(req POST "$SO/$OID/changes" "$(chg CREDIT NET45 "")" "$TB1")"); msg "$E4" "$NOTE_REQUIRED"
expect 200 "$(req POST "$SO/$OID/changes" "$(chg CREDIT NET45 "$WHY")" "$TB1")" >/dev/null
G=$(expect 200 "$(req GET "$SO/$OID" '' "$TB1")")
[[ "$(echo "$G" | jq -r '.terms.paymentTerm + "|" + (.terms.paymentLoosened|tostring)')" == "NET45|true" ]] || fail "modificación aplicada: $(echo "$G" | jq -c .terms)"
ok "vista previa con bloqueo, 403 al vendedor, 400 sin motivo, aplicada con motivo"

printf '\n\033[1;32mHumo de la forma de pago (Lotes 260 y 271): todo bien.\033[0m\n'
