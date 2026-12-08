#!/usr/bin/env bash
# Prueba de humo de la autorización de ventas a clientes con facturas vencidas (Lote 258) contra un API levantado: un reporte «Facturas abiertas» de QuickBooks
# SINTÉTICO generado aquí (nombres inventados, números 2025-9xxx; nunca datos reales de clientes) deja a cuatro clientes inventados con vencido; la compañía en BLOCK;
# un vendedor SIN orders.overdue_override y un supervisor CON él y tope de 500. Recorre: el bloqueo (422 overdue_blocked con canRequestAuthorization), pedir
# autorización (nota), la doble solicitud (409), la orden bloqueada para editar (409) y con la marca en la lista y en la ficha, la cola (el vendedor solo las suyas;
# el supervisor con su tope y «Requiere un tope mayor»), el tope excedido (422 overdue_authorization_limit_exceeded de la orden y de la promesa, con el mensaje
# exacto; la solicitud sigue pendiente), autorizar con promesa de pago (la orden queda solicitada), autorizar dos veces (409), rechazar sin motivo (400) y con motivo
# (el vendedor ve el motivo), retirar (y retirar dos veces: 409), la promesa de pago (fecha y monto obligatorios, una orden cubierta que la consume, revocar y revocar
# dos veces), el tope de una persona (400 y admin.users), las horas de caducidad (400) y los 403 del vendedor. Cada mensaje se compara con el texto exacto (X-Lang: es).
# NUNCA contra Brevo ni correo real: se NIEGA a correr si el canal EMAIL está configurado y no es local (buzón). No verifica correos. Solo contra un API en
# Development, nunca contra TEST ni producción: crea datos con el sufijo $TS (almacén, producto, clientes, órdenes, roles, usuarios) y no los borra; confirma un reporte
# de cobros (pasa a ser la foto vigente de la compañía de prueba); el modo del bloqueo y las horas de caducidad de la compañía los deja como los encontró.
# Requiere: curl, jq, iconv, date de GNU. Uso: scripts/smoke-autorizacion-ventas.sh [base_url]   (API de pruebas: scripts/api-para-pruebas.ps1, con Auth__Onboarding__Enabled=false)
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
import() { local f=$1; shift; local args=(-sS -X POST "$BASE/api/v1/receivables/import" -H 'Accept: application/json' -H 'X-Lang: es' -H "Authorization: Bearer $TOKEN" -F "file=@$f;type=text/csv")
  for kv in "$@"; do args+=(--form-string "$kv"); done
  curl "${args[@]}" -w '\n%{http_code}'; }
expect() { local code; code=$(echo "$2" | tail -n1); local body; body=$(echo "$2" | sed '$d'); [[ "$code" == "$1" ]] || fail "esperado HTTP $1, recibido $code: $body"; echo "$body"; }
# msg: el cuerpo de error trae exactamente ese texto (en title o en errors)
msg() { echo "$1" | jq -e --arg m "$2" 'tostring | contains($m)' >/dev/null || fail "mensaje esperado «$2»: $1"; }
# check JSON DESCRIPCIÓN [ARGUMENTOS_JQ…] FILTRO_JQ: el JSON cumple el filtro (el último argumento)
check() { local json=$1 desc=$2; shift 2; echo "$json" | jq -e "$@" >/dev/null || fail "$desc: $json"; }
TS=$(date +%s)
SFX=$(printf '%s' "$TS" | tail -c 6 | tr '0123456789' 'ABCDEFGHJK')
HOY=$(TZ=America/Puerto_Rico date +%F)
dplus() { TZ=America/Puerto_Rico date -d "$HOY +$1 day" +%F; }
mdy()   { TZ=America/Puerto_Rico date -d "$HOY -$1 day" +%m/%d/%Y; }

step "login"
TOKEN=$(expect 200 "$(req POST /api/v1/auth/login "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"deviceInfo\":\"smoke-autorizacion-ventas\"}")" | jq -r .tokens.accessToken)
ME=$(expect 200 "$(req GET /api/v1/me)"); TID=$(echo "$ME" | jq -r .tenantId); ok "token del administrador (compañía $TID)"

step "guarda de correo: nunca contra Brevo"
CH=$(expect 200 "$(req GET /api/v1/notifications/channels)")
EMAIL_CONF=$(echo "$CH" | jq -r '[.[] | select(.channel=="EMAIL")][0].isConfigured // false')
EMAIL_LOCAL=$(echo "$CH" | jq -r '[.[] | select(.channel=="EMAIL")][0].isLocal // false')
if [[ "$EMAIL_CONF" == "true" && "$EMAIL_LOCAL" != "true" ]]; then fail "el API tiene correo real (Brevo): esta prueba no corre así; levante el API sin llave (scripts/api-para-pruebas.ps1)"; fi
ok "sin correo real"

PEMAIL="${TEIKEM_PLATFORM_EMAIL:-teikem+support@cerevelo.com}"; PPASS="${TEIKEM_PLATFORM_PASSWORD:-$PASS}"
platform_token() {
  local t; t=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$PEMAIL\",\"password\":\"$PPASS\",\"tenantId\":$1,\"deviceInfo\":\"smoke-autorizacion-ventas\"}")" | jq -r .tokens.accessToken)
  expect 200 "$(req POST /api/v1/auth/reauth "{\"password\":\"$PPASS\"}" "$t")" | jq -r .accessToken; }
set_module() {
  local ptok=$1 target=$2 mod=$2 r c dep
  for _ in 1 2 3 4 5 6; do
    r=$(req PUT /api/v1/modules/$mod '{"isEnabled":true}' "$ptok"); c=$(echo "$r" | tail -n1)
    if [[ "$c" == "200" ]]; then [[ "$mod" == "$target" ]] && return 0; mod=$target; continue; fi
    dep=$(echo "$r" | sed '$d' | jq -r '.title' | sed -n "s/.*depende de '\([A-Z_]*\)'.*/\1/p"); [[ -n "$dep" ]] || fail "no se pudo encender $mod: $r"
    mod=$dep
  done
  fail "$target no quedó encendido: $r"; }
step "módulo SALES_ORDERS encendido"
PTOK=$(platform_token "$TID"); set_module "$PTOK" SALES_ORDERS; ok "SALES_ORDERS"

step "ajustes de la compañía: horas de caducidad (400 fuera de rango) y modo BLOCK (se restablecen al final)"
ORIG=$(expect 200 "$(req GET /api/v1/tenant/settings)" | jq -c '{overdueGuardMode,authRequestExpiryHours}')
restore() { [[ -n "${ORIG:-}" && -n "${TOKEN:-}" ]] && req PUT /api/v1/tenant/settings "$ORIG" >/dev/null 2>&1 || true; rm -rf "$TMPD"; }
trap restore EXIT
msg "$(expect 400 "$(req PUT /api/v1/tenant/settings '{"authRequestExpiryHours":0}')")" "Las horas para que caduque una solicitud de autorización van de 1 a 720."
msg "$(expect 400 "$(req PUT /api/v1/tenant/settings '{"authRequestExpiryHours":721}')")" "Las horas para que caduque una solicitud de autorización van de 1 a 720."
check "$(expect 200 "$(req PUT /api/v1/tenant/settings '{"overdueGuardMode":"BLOCK","authRequestExpiryHours":48}')")" "BLOCK y 48 h" '.overdueGuardMode=="BLOCK" and .authRequestExpiryHours==48'
ok "400 con 0 y 721 horas; compañía en BLOCK con 48 h (antes: $ORIG)"

step "preparar: almacén con existencia, producto y cuatro clientes inventados"
W=$(expect 200 "$(req POST /api/v1/warehouses "{\"code\":\"AUT$TS\",\"name\":\"Autorizaciones $TS\"}")" | jq -r .warehouse.publicId)
ZP=$(expect 200 "$(req POST "/api/v1/warehouses/$W/zones" '{"code":"PCK","name":"Picking","zoneType":"PICKING"}')" | jq -r .id)
BP=$(expect 200 "$(req POST "/api/v1/warehouses/$W/bins" "{\"zoneId\":$ZP,\"code\":\"P-01\"}")" | jq -r .id)
P=$(expect 200 "$(req POST /api/v1/products "{\"sku\":\"AUT$TS\",\"name\":\"Guantes de humo $TS\",\"purchaseCost\":2,\"salePrice\":10}")" | jq -r .product.publicId)
expect 200 "$(req POST /api/v1/inventory/adjustments "$(jq -cn --arg p "$P" --arg w "$W" --argjson b "$BP" '{productPublicId:$p,warehousePublicId:$w,binId:$b,quantity:900,reason:"FOUND",notes:"humo autorizacion de ventas"}')")" >/dev/null
mkclient() { expect 200 "$(req POST /api/v1/clients "{\"name\":\"$1\",\"paymentTerm\":\"NET30\",\"contract\":{\"startDate\":\"2026-01-01\"}}")" | jq -r .publicId; }
NA="Farmacia Humo Autoriza $SFX"; NB="Colmado Humo Rechaza $SFX"; NC="Botica Humo Retira $SFX"; ND="Tienda Humo Promesa $SFX"
A=$(mkclient "$NA"); B=$(mkclient "$NB"); C=$(mkclient "$NC"); D=$(mkclient "$ND")
ok "almacén $W, producto con 900, clientes $NA / $NB / $NC / $ND"

step "reporte de cobros SINTÉTICO confirmado: 300.00 vencido (90 días) por cliente"
CSV="$TMPD/Open Invoices AUT $SFX.csv"
{
  printf ',"Type","Date","Num","P. O. #","Name","Terms","Due Date","Class","Aging","Open Balance"\r\n'
  i=0
  for N in "$NA" "$NB" "$NC" "$ND"; do
    i=$((i+1)); U=$(echo "$N" | tr '[:lower:]' '[:upper:]')
    printf '"%s",,,,,,,,,,\r\n' "$U"
    printf ',"Invoice","%s","2025-9%s%s",,"%s","Net 30","%s",,"90",300.00\r\n' "$(mdy 120)" "${SFX:0:3}" "$i" "$U" "$(mdy 90)"
    printf '"Total %s",,,,,,,,,,300.00\r\n' "$U"
  done
  printf '"TOTAL",,,,,,,,,,1200.00\r\n'
} | iconv -f UTF-8 -t WINDOWS-1252 > "$CSV"
check "$(expect 200 "$(import "$CSV" "dryRun=false" "cutoffDate=$HOY")")" "confirmación del reporte" '.dryRun==false and .batchPublicId!=null and .counts.external>=4'
check "$(expect 200 "$(req GET "/api/v1/clients/$A/receivable")")" "Alfa bloqueado" '.guard.decision=="BLOCK" and .overdue==300'
ok "reporte confirmado; los cuatro clientes con 300.00 vencido y la decisión BLOCK"

step "vendedor SIN orders.overdue_override y supervisor CON él (tope 500)"
mkuser() { # NOMBRE_ROL PERMISOS_JSON CORREO NOMBRE -> id
  expect 200 "$(req POST /api/v1/roles "{\"name\":\"$1\",\"permissions\":$2}")" >/dev/null
  expect 200 "$(req POST /api/v1/users "{\"email\":\"$3\",\"fullName\":\"$4\",\"password\":\"$PASS\",\"roles\":[\"$1\"]}")" | jq -r .user.id; }
SELLER_EMAIL="vende.aut$TS@teikem.local"; SUP_EMAIL="supervisa.aut$TS@teikem.local"
SID=$(mkuser "Vende con vencido $TS" '["sales.view","sales.create","clients.read"]' "$SELLER_EMAIL" "Vendedor Humo $TS")
VID=$(mkuser "Supervisa vencido $TS" '["sales.view","sales.create","clients.read","orders.overdue_override"]' "$SUP_EMAIL" "Supervisor Humo $TS")
TS_=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$SELLER_EMAIL\",\"password\":\"$PASS\",\"deviceInfo\":\"smoke-autorizacion-ventas\"}")" | jq -r .tokens.accessToken)
TV=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$SUP_EMAIL\",\"password\":\"$PASS\",\"deviceInfo\":\"smoke-autorizacion-ventas\"}")" | jq -r .tokens.accessToken)
check "$(expect 200 "$(req GET /api/v1/users/$VID/overdue-auth-limit)")" "sin tope" '.hasLimit==false'
msg "$(expect 400 "$(req PUT /api/v1/users/$VID/overdue-auth-limit '{"maxAmount":0}')")" "El tope de autorización debe ser mayor que 0, hasta 100,000,000, con dos decimales."
msg "$(expect 400 "$(req PUT /api/v1/users/$VID/overdue-auth-limit '{}')")" "Indique el tope de autorización."
check "$(expect 200 "$(req PUT /api/v1/users/$VID/overdue-auth-limit '{"maxAmount":500}')")" "tope 500" '.hasLimit==true and .maxAmount==500'
expect 403 "$(req GET /api/v1/users/$VID/overdue-auth-limit '' "$TS_")" >/dev/null
ok "vendedor $SID y supervisor $VID (tope 500; 400 sin monto y con 0; 403 para el vendedor)"

mkorder() { # CLIENTE CANTIDAD -> publicId (borrador del vendedor)
  expect 200 "$(req POST /api/v1/sales-orders "$(jq -cn --arg w "$W" --arg c "$1" --arg p "$P" --argjson q "$2" '{warehousePublicId:$w,clientPublicId:$c,lines:[{productPublicId:$p,quantity:$q}]}')" "$TS_")" | jq -r .publicId; }

step "bloqueo y pedir autorización (vendedor)"
OA=$(mkorder "$A" 2)
BL=$(expect 422 "$(req POST /api/v1/sales-orders/$OA/request '{}' "$TS_")")
check "$BL" "422 overdue_blocked con canRequestAuthorization" '.code=="overdue_blocked" and .errors.canRequestAuthorization[0]=="true" and .errors.overdue[0]=="300.00"'
msg "$BL" "El cliente tiene 300.00 vencido (la factura más vieja lleva 90 días)."
check "$(expect 200 "$(req GET /api/v1/sales-orders/$OA/availability '' "$TS_")")" "disponibilidad" '.overdue.decision=="BLOCK" and .overdue.canRequestAuthorization==true'
msg "$(expect 400 "$(req POST /api/v1/sales-orders/$OA/request-authorization "$(jq -cn --arg n "$(printf 'x%.0s' $(seq 1 501))" '{note:$n}')" "$TS_")")" "La nota puede tener hasta 500 caracteres."
RA=$(expect 200 "$(req POST /api/v1/sales-orders/$OA/request-authorization '{"note":"El cliente paga el viernes"}' "$TS_")")
check "$RA" "solicitud PENDING" '.status=="PENDING" and .requestNote=="El cliente paga el viernes" and .isMine==true and .canAuthorize==false and .orderTotal>0'
RAID=$(echo "$RA" | jq -r .publicId); TOTAL_A=$(echo "$RA" | jq -r .orderTotal)
msg "$(expect 409 "$(req POST /api/v1/sales-orders/$OA/request-authorization '{}' "$TS_")")" "La orden ya tiene una solicitud de autorización pendiente."
msg "$(expect 409 "$(req PATCH /api/v1/sales-orders/$OA '{"notes":"cambio"}' "$TS_")")" "La orden espera autorización por facturas vencidas: retire la solicitud para editarla o solicitarla."
BL2=$(expect 422 "$(req POST /api/v1/sales-orders/$OA/request '{}' "$TS_")")
check "$BL2" "422 con la solicitud pendiente" --arg r "$RAID" '.errors.pendingRequestId[0]==$r and .errors.canRequestAuthorization[0]=="false"'
check "$(expect 200 "$(req GET /api/v1/sales-orders/$OA '' "$TS_")")" "ficha pendiente" '.status=="DRAFT" and .awaitingAuthorization==true and .authorization.status=="PENDING"'
check "$(expect 200 "$(req GET "/api/v1/sales-orders?q=$(jq -rn --arg s "$(req GET /api/v1/sales-orders/$OA '' "$TS_" | sed '$d' | jq -r .number)" '$s|@uri')" '' "$TS_")")" "lista con la marca" '[.items[]|select(.awaitingAuthorization==true)]|length>=1'
ok "422 → solicitud $RAID (total $TOTAL_A); 400 nota larga; 409 doble y al editar; 422 con pendingRequestId; marca en ficha y lista"

step "la cola: el vendedor ve las suyas; 403 al autorizar; el supervisor con su tope"
check "$(expect 200 "$(req GET '/api/v1/sales-orders/authorizations?status=PENDING' '' "$TS_")")" "cola del vendedor" --arg r "$RAID" '.canAuthorize==false and ([.items[]|select(.publicId==$r)]|length)==1 and ([.items[]|select(.isMine!=true)]|length)==0'
msg "$(expect 403 "$(req POST /api/v1/sales-orders/authorizations/$RAID/approve '{}' "$TS_")")" "No tiene permiso para esta acción."
msg "$(expect 403 "$(req POST /api/v1/sales-orders/authorizations/$RAID/reject '{"note":"no"}' "$TS_")")" "No tiene permiso para esta acción."
msg "$(expect 400 "$(req GET '/api/v1/sales-orders/authorizations?status=RARO' '' "$TV")")" "El estado debe ser PENDING, APPROVED, REJECTED, EXPIRED o WITHDRAWN."
Q=$(expect 200 "$(req GET '/api/v1/sales-orders/authorizations?status=PENDING&take=200' '' "$TV")")
check "$Q" "cola del supervisor" --arg r "$RAID" '.canAuthorize==true and .myLimit==500 and ([.items[]|select(.publicId==$r and .canAuthorize==true and .requiresHigherLimit==false)]|length)==1'
DT=$(expect 200 "$(req GET /api/v1/sales-orders/authorizations/$RAID '' "$TV")")
check "$DT" "detalle" '.request.status=="PENDING" and .receivable.overdue==300 and (.receivable.invoices|length)>=1 and .myLimit==500'
ok "el vendedor solo las suyas y 403 al autorizar/rechazar; el supervisor ve la cola con su tope (500) y el detalle con el vencido"

step "tope excedido: la orden grande pide un tope mayor (422) y la solicitud sigue pendiente"
OB=$(mkorder "$B" 60)
RB=$(expect 200 "$(req POST /api/v1/sales-orders/$OB/request-authorization '{"note":"Pedido grande"}' "$TS_")"); RBID=$(echo "$RB" | jq -r .publicId)
check "$(expect 200 "$(req GET '/api/v1/sales-orders/authorizations?status=PENDING&take=200' '' "$TV")")" "«Requiere un tope mayor»" --arg r "$RBID" '[.items[]|select(.publicId==$r and .requiresHigherLimit==true and .canAuthorize==false)]|length==1'
LIM=$(expect 422 "$(req POST /api/v1/sales-orders/authorizations/$RBID/approve '{}' "$TV")")
check "$LIM" "422 del tope de la orden" '.code=="overdue_authorization_limit_exceeded" and .errors.kind[0]=="ORDER" and .errors.limit[0]=="500.00"'
msg "$LIM" "El total de la orden ($(echo "$LIM" | jq -r '.errors.amount[0]')) pasa de su tope de autorización (500.00). Pídale a alguien con un tope mayor."
check "$(expect 200 "$(req GET /api/v1/sales-orders/authorizations/$RBID '' "$TV")")" "sigue pendiente" '.request.status=="PENDING"'
ok "422 overdue_authorization_limit_exceeded (ORDER) con el mensaje exacto; la solicitud $RBID sigue pendiente"

step "autorizar con promesa de pago (el monto de la promesa también contra el tope)"
PLIM=$(expect 422 "$(req POST /api/v1/sales-orders/authorizations/$RAID/approve "$(jq -cn --arg d "$(dplus 7)" '{note:"Paga el viernes",grantClient:{validUntil:$d,maxAmount:900}}')" "$TV")")
check "$PLIM" "422 del tope de la promesa" '.code=="overdue_authorization_limit_exceeded" and .errors.kind[0]=="PROMISE"'
msg "$PLIM" "El total de la promesa (900.00) pasa de su tope de autorización (500.00). Pídale a alguien con un tope mayor."
msg "$(expect 400 "$(req POST /api/v1/sales-orders/authorizations/$RAID/approve "$(jq -cn --arg d "$(dplus 7)" '{grantClient:{validUntil:$d}}')" "$TV")")" "Indique hasta qué monto se autoriza al cliente."
AP=$(expect 200 "$(req POST /api/v1/sales-orders/authorizations/$RAID/approve "$(jq -cn --arg d "$(dplus 7)" '{note:"Paga el viernes",grantClient:{validUntil:$d,maxAmount:400,note:"Promesa del viernes"}}')" "$TV")")
check "$AP" "autorizada y solicitada" --arg d "$(dplus 7)" '.request.status=="APPROVED" and .order.status=="REQUESTED" and .authorization.maxAmount==400 and .authorization.validUntil==$d'
msg "$(expect 409 "$(req POST /api/v1/sales-orders/authorizations/$RAID/approve '{}' "$TV")")" "La solicitud de autorización ya no está pendiente."
check "$(expect 200 "$(req GET /api/v1/sales-orders/$OA '' "$TS_")")" "la orden del vendedor" '.status=="REQUESTED" and .awaitingAuthorization!=true and .authorization.status=="APPROVED"'
ok "422 del monto de la promesa (900 > 500) y 400 sin monto; autorizada con promesa de 400: la orden quedó REQUESTED; 409 al autorizar otra vez"

step "rechazar: sin motivo 400; con motivo el vendedor ve el motivo y la orden vuelve a ser editable"
msg "$(expect 400 "$(req POST /api/v1/sales-orders/authorizations/$RBID/reject '{}' "$TV")")" "Escriba el motivo del rechazo."
msg "$(expect 400 "$(req POST /api/v1/sales-orders/authorizations/$RBID/reject '{"note":"   "}' "$TV")")" "Escriba el motivo del rechazo."
check "$(expect 200 "$(req POST /api/v1/sales-orders/authorizations/$RBID/reject '{"note":"Que pague la factura de agosto primero"}' "$TV")")" "rechazada" '.status=="REJECTED"'
check "$(expect 200 "$(req GET /api/v1/sales-orders/$OB '' "$TS_")")" "el vendedor ve el motivo" '.status=="DRAFT" and .awaitingAuthorization!=true and .authorization.status=="REJECTED" and .authorization.decisionNote=="Que pague la factura de agosto primero"'
expect 200 "$(req PATCH /api/v1/sales-orders/$OB '{"notes":"corregida"}' "$TS_")" >/dev/null
ok "400 sin motivo; rechazada con motivo; la orden volvió a borrador editable"

step "retirar la solicitud"
OC=$(mkorder "$C" 3)
RC=$(expect 200 "$(req POST /api/v1/sales-orders/$OC/request-authorization '{}' "$TS_")"); RCID=$(echo "$RC" | jq -r .publicId)
check "$(expect 200 "$(req POST /api/v1/sales-orders/$OC/request-authorization/withdraw '{}' "$TS_")")" "retirada" '.status=="WITHDRAWN"'
msg "$(expect 409 "$(req POST /api/v1/sales-orders/$OC/request-authorization/withdraw '{}' "$TS_")")" "La orden no tiene una solicitud de autorización pendiente."
check "$(expect 200 "$(req GET /api/v1/sales-orders/$OC '' "$TS_")")" "editable" '.awaitingAuthorization!=true and .authorization.status=="WITHDRAWN"'
expect 200 "$(req PATCH /api/v1/sales-orders/$OC '{"notes":"ya editable"}' "$TS_")" >/dev/null
msg "$(expect 409 "$(req POST /api/v1/sales-orders/authorizations/$RCID/approve '{}' "$TV")")" "La solicitud de autorización ya no está pendiente."
ok "retirada $RCID; 409 al retirar otra vez y al autorizarla; la orden vuelve a ser editable"

step "promesa de pago: fecha y monto obligatorios, una orden cubierta la consume, revocar"
PR=/api/v1/clients/$D/overdue-authorizations
msg "$(expect 400 "$(req POST $PR "$(jq -cn --arg d "$(dplus 5)" '{validUntil:$d}')" "$TV")")" "Indique hasta qué monto se autoriza al cliente."
msg "$(expect 400 "$(req POST $PR '{"maxAmount":100}' "$TV")")" "Indique hasta qué fecha se autoriza al cliente."
msg "$(expect 400 "$(req POST $PR "$(jq -cn --arg d "$(TZ=America/Puerto_Rico date -d "$HOY -1 day" +%F)" '{validUntil:$d,maxAmount:100}')" "$TV")")" "La fecha de la promesa de pago no puede ser anterior a hoy."
msg "$(expect 400 "$(req POST $PR "$(jq -cn --arg d "$(dplus 400)" '{validUntil:$d,maxAmount:100}')" "$TV")")" "La promesa de pago puede llegar hasta 365 días después de hoy."
msg "$(expect 400 "$(req POST $PR "$(jq -cn --arg d "$(dplus 5)" '{validUntil:$d,maxAmount:0}')" "$TV")")" "El monto de la promesa de pago debe ser mayor que 0, hasta 100,000,000, con dos decimales."
msg "$(expect 422 "$(req POST $PR "$(jq -cn --arg d "$(dplus 5)" '{validUntil:$d,maxAmount:900}')" "$TV")")" "El total de la promesa (900.00) pasa de su tope de autorización (500.00). Pídale a alguien con un tope mayor."
PD=$(expect 200 "$(req POST $PR "$(jq -cn --arg d "$(dplus 5)" '{validUntil:$d,maxAmount:300,note:"Paga el 15"}')" "$TV")"); PDID=$(echo "$PD" | jq -r .publicId)
check "$PD" "promesa" '.status=="ACTIVE" and .isCurrent==true and .maxAmount==300 and .usedAmount==0'
check "$(expect 200 "$(req GET $PR '' "$TV")")" "promesas del cliente" --arg p "$PDID" '.current.publicId==$p and .myLimit==500 and .canGrant==true'
check "$(expect 200 "$(req GET "/api/v1/clients/$D/receivable" '' "$TV")")" "resumen con la promesa" --arg p "$PDID" '.activeAuthorization.publicId==$p'
OD=$(mkorder "$D" 2)
RQ=$(expect 200 "$(req POST /api/v1/sales-orders/$OD/request '{}' "$TS_")")
check "$RQ" "orden cubierta por la promesa" '.status=="REQUESTED" and .overdue.coveredByAuthorization==true'
check "$(expect 200 "$(req GET $PR '' "$TV")")" "la promesa se consumió" --arg p "$PDID" '.current.publicId==$p and .current.usedAmount>0'
msg "$(expect 409 "$(req POST /api/v1/sales-orders/$(mkorder "$D" 1)/request-authorization '{}' "$TS_")")" "El cliente no está bloqueado por facturas vencidas: solicite la orden directamente."
check "$(expect 200 "$(req POST $PR/$PDID/revoke '{"note":"No cumplió"}' "$TV")")" "revocada" '.status=="REVOKED" and .revokeNote=="No cumplió"'
msg "$(expect 409 "$(req POST $PR/$PDID/revoke '{}' "$TV")")" "La promesa de pago ya estaba revocada."
check "$(expect 422 "$(req POST /api/v1/sales-orders/$(mkorder "$D" 1)/request '{}' "$TS_")")" "bloqueado otra vez" '.code=="overdue_blocked" and .errors.canRequestAuthorization[0]=="true"'
ok "400 de fecha y monto, 422 del tope; promesa $PDID cubre una orden (la consume), 409 al pedir autorización con promesa; revocada (409 otra vez) y el cliente vuelve a bloquear"

step "403 del vendedor en promesas y en el tope"
expect 403 "$(req GET $PR '' "$TS_")" >/dev/null
expect 403 "$(req POST $PR "$(jq -cn --arg d "$(dplus 5)" '{validUntil:$d,maxAmount:100}')" "$TS_")" >/dev/null
expect 403 "$(req PUT /api/v1/users/$VID/overdue-auth-limit '{"maxAmount":900}' "$TS_")" >/dev/null
check "$(expect 200 "$(req GET /api/v1/users/$VID/overdue-auth-limit)")" "el tope no cambió" '.maxAmount==500'
expect 204 "$(req DELETE /api/v1/users/$VID/overdue-auth-limit)" >/dev/null
check "$(expect 200 "$(req GET /api/v1/users/$VID/overdue-auth-limit)")" "sin tope otra vez" '.hasLimit==false'
ok "403 al ver/dar promesas y al cambiar el tope; DELETE deja al supervisor sin tope"

printf '\n\033[1;32mHumo de la autorización de ventas con vencido (Lote 258): todo en orden\033[0m\n'
