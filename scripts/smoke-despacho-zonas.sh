#!/usr/bin/env bash
# Prueba de humo del despacho por orden — zonas con hora de corte y día de despacho (Lote 263) contra un API levantado: el modo de despacho de la compañía
# (salesDispatchMode BATCH | ORDER, 400 con el mensaje exacto), niveles de zona con hora de corte (cutoffTime HH:mm, 400 con el mensaje exacto, clearCutoff), la zona
# y el día de despacho de la orden de venta (borrador con zona y sin día; al solicitar: Isla con corte 00:00 sale después y Metro sin corte sale hoy; recogida sin zona),
# los filtros de la lista (zoneGroupIds, zoneIds, noZone), la zona forzada del cliente (400 con el mensaje exacto; gana sobre la del consignatario; se quita), cambiar
# el consignatario del borrador vuelve a calcular la zona, «Asignar zona» pone la zona a las órdenes solicitadas sin tocar el día, y la recolección libre bloqueada por
# la exigencia de documento (D-11, 409 con el mensaje exacto) si lleva un producto de cliente, solo o mezclado; con solo productos propios pasa (2026-12-21). La hora de corte, los días hábiles y los feriados con hora fija los cubren las pruebas con SQL Server
# (Lote263DispatchZonesSqlTests) y las reglas puras (Lote263DispatchRulesTests). Cada mensaje de error se compara con el texto exacto (X-Lang: es).
# NUNCA contra Brevo ni correo real: se NIEGA a correr si el canal EMAIL está configurado y no es local (buzón). No verifica correos. Solo contra un API en
# Development, nunca contra TEST ni producción: crea datos con el sufijo $TS (niveles, zonas, cliente, almacén, producto, órdenes); al final inactiva sus zonas y niveles
# y deja el modo de despacho y la exigencia de documento como estaban.
# Requiere: curl, jq. Uso: scripts/smoke-despacho-zonas.sh [base_url]   (API de pruebas: scripts/api-para-pruebas.ps1, con Auth__Onboarding__Enabled=false)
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
MODE_INVALID="El modo de despacho debe ser BATCH (por lotes) u ORDER (por orden)."
CUTOFF_INVALID="La hora de corte debe tener el formato HH:mm (de 00:00 a 23:59)."
COLLECT_BLOCKED="La compañía exige despachar contra una orden de venta. Despache desde la orden; no se puede recolectar sin documento. Los productos propios de la compañía (sin cliente) no necesitan documento."

step "login"
TOKEN=$(expect 200 "$(req POST /api/v1/auth/login "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"deviceInfo\":\"smoke-despacho-zonas\"}")" | jq -r .tokens.accessToken); ok "token"
ME=$(expect 200 "$(req GET /api/v1/me)"); TID=$(echo "$ME" | jq -r .tenantId)
[[ "$TID" =~ ^[0-9]+$ ]] || fail "no se pudo leer la compañía en /me: $ME"; ok "compañía $TID"

step "guarda de correo: nunca contra Brevo"
CH=$(expect 200 "$(req GET /api/v1/notifications/channels)")
EMAIL_CONF=$(echo "$CH" | jq -r '[.[] | select(.channel=="EMAIL")][0].isConfigured // false')
EMAIL_LOCAL=$(echo "$CH" | jq -r '[.[] | select(.channel=="EMAIL")][0].isLocal // false')
if [[ "$EMAIL_CONF" == "true" && "$EMAIL_LOCAL" != "true" ]]; then fail "el API tiene correo real (Brevo): esta prueba no corre así; levante el API sin llave (scripts/api-para-pruebas.ps1)"; fi
ok "sin correo real"

# SALES_ORDERS (y las zonas: LTL_GROUND; los niveles: CATALOG) los enciende el administrador de la plataforma (con reautenticación). Encenderlos otra vez no hace daño.
PEMAIL="${TEIKEM_PLATFORM_EMAIL:-teikem+support@cerevelo.com}"; PPASS="${TEIKEM_PLATFORM_PASSWORD:-$PASS}"
step "módulos SALES_ORDERS, CATALOG y LTL_GROUND encendidos"
PT=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$PEMAIL\",\"password\":\"$PPASS\",\"tenantId\":$TID,\"deviceInfo\":\"smoke-despacho-zonas\"}")" | jq -r .tokens.accessToken)
PTOK=$(expect 200 "$(req POST /api/v1/auth/reauth "{\"password\":\"$PPASS\"}" "$PT")" | jq -r .accessToken)
for m in SALES_ORDERS CATALOG LTL_GROUND; do
  expect 200 "$(req PUT /api/v1/modules/$m '{"isEnabled":true}' "$PTOK")" | jq -e --arg m "$m" '.[] | select(.key==$m) | .isEnabled' >/dev/null || fail "encender $m"
done
ok "módulos encendidos"

step "modo de despacho de la compañía: BATCH | ORDER, inválido 400"
SET=$(expect 200 "$(req GET /api/v1/tenant/settings)")
MODE0=$(echo "$SET" | jq -r '.salesDispatchMode'); [[ "$MODE0" =~ ^(BATCH|ORDER)$ ]] || fail "salesDispatchMode: $MODE0"
REQ0=$(echo "$SET" | jq -r '.dispatchRequirement')
E=$(expect 400 "$(req PUT /api/v1/tenant/settings '{"salesDispatchMode":"LOTES"}')"); msg "$E" "$MODE_INVALID"
echo "$E" | jq -e '.errors.salesDispatchMode' >/dev/null || fail "el 400 va en salesDispatchMode: $E"
[[ "$(expect 200 "$(req PUT /api/v1/tenant/settings '{"salesDispatchMode":"order"}')" | jq -r .salesDispatchMode)" == "ORDER" ]] || fail "guardar ORDER"
[[ "$(expect 200 "$(req GET /api/v1/tenant/settings)" | jq -r .salesDispatchMode)" == "ORDER" ]] || fail "leer ORDER"
ok "estaba en $MODE0; LOTES 400 con el mensaje exacto; ORDER guardado"

step "niveles de zona con hora de corte"
GI=$(expect 200 "$(req POST /api/v1/zone-groups "{\"code\":\"IS$TS\",\"name\":\"Isla $TS\",\"cutoffTime\":\"11:00\"}")")
[[ "$(echo "$GI" | jq -r .cutoffTime)" == "11:00" ]] || fail "corte al crear: $GI"; GIID=$(echo "$GI" | jq -r .id)
E=$(expect 400 "$(req PATCH /api/v1/zone-groups/$GIID '{"cutoffTime":"25:00"}')"); msg "$E" "$CUTOFF_INVALID"
echo "$E" | jq -e '.errors.cutoffTime' >/dev/null || fail "el 400 va en cutoffTime: $E"
[[ "$(expect 200 "$(req PATCH /api/v1/zone-groups/$GIID '{"clearCutoff":true}')" | jq -r .cutoffTime)" == "null" ]] || fail "quitar el corte"
# corte a medianoche: toda solicitud del día queda después del corte (sale el siguiente día hábil)
[[ "$(expect 200 "$(req PATCH /api/v1/zone-groups/$GIID '{"cutoffTime":"00:00"}')" | jq -r .cutoffTime)" == "00:00" ]] || fail "corte 00:00"
GMID=$(expect 200 "$(req POST /api/v1/zone-groups "{\"code\":\"MT$TS\",\"name\":\"Metro $TS\"}")" | jq -r .id)
[[ "$(expect 200 "$(req GET /api/v1/zone-groups)" | jq -r --argjson g "$GMID" '.[] | select(.id==$g) | .cutoffTime')" == "null" ]] || fail "Metro sin corte"
ok "Isla con corte (25:00 400; quitar; 00:00); Metro sin corte"

step "zonas de despacho por pueblo"
ZI=$(expect 200 "$(req POST /api/v1/dispatch-zones "{\"code\":\"ZI$TS\",\"name\":\"Zona isla $TS\",\"zoneGroupId\":$GIID}")" | jq -r .id)
ZM=$(expect 200 "$(req POST /api/v1/dispatch-zones "{\"code\":\"ZM$TS\",\"name\":\"Zona metro $TS\",\"zoneGroupId\":$GMID}")" | jq -r .id)
expect 200 "$(req POST /api/v1/dispatch-zones/$ZI/members "{\"matchType\":\"MUNICIPALITY\",\"matchValue\":\"Isla $TS\"}")" >/dev/null
expect 200 "$(req POST /api/v1/dispatch-zones/$ZM/members "{\"matchType\":\"MUNICIPALITY\",\"matchValue\":\"Metro $TS\"}")" >/dev/null
ok "ZI$TS (Isla) y ZM$TS (Metro)"

step "cliente con consignatarios, almacén y producto con existencia"
CP=$(expect 200 "$(req POST /api/v1/clients "{\"name\":\"Farmacia Zonas $TS\",\"contract\":{\"startDate\":\"2026-01-01\"}}")" | jq -r .publicId)
mkloc() { expect 200 "$(req POST /api/v1/locations "{\"clientPublicId\":\"$CP\",\"name\":\"$1 $TS\",\"locationType\":\"DELIVERY\",\"line1\":\"Calle 1\",\"city\":\"$1 $TS\",\"country\":\"PR\"}")" | jq -r .publicId; }
LI=$(mkloc Isla); LM=$(mkloc Metro); LN=$(mkloc Nada)
W=$(expect 200 "$(req POST /api/v1/warehouses "{\"code\":\"Z$TS\",\"name\":\"Zonas $TS\"}")" | jq -r .warehouse.publicId)
ZP=$(expect 200 "$(req POST "/api/v1/warehouses/$W/zones" '{"code":"PCK","name":"Picking","zoneType":"PICKING"}')" | jq -r .id)
BP=$(expect 200 "$(req POST "/api/v1/warehouses/$W/bins" "{\"zoneId\":$ZP,\"code\":\"P-01\"}")" | jq -r .id)
PN=$(expect 200 "$(req POST /api/v1/products "{\"sku\":\"ZN$TS\",\"name\":\"Producto zonas $TS\",\"purchaseCost\":2,\"salePrice\":7}")" | jq -r .product.publicId)
expect 200 "$(req POST /api/v1/inventory/adjustments "$(jq -cn --arg p "$PN" --arg w "$W" --argjson b "$BP" '{productPublicId:$p,warehousePublicId:$w,binId:$b,quantity:50,reason:"FOUND",notes:"humo zonas"}')")" >/dev/null
draft() { expect 200 "$(req POST $SO "$(jq -cn --arg w "$W" --arg c "$CP" --arg n "$PN" --arg l "$1" '{warehousePublicId:$w,clientPublicId:$c,deliveryMode:"DELIVERY",consigneePublicId:$l,lines:[{productPublicId:$n,quantity:1}]}')")"; }
pickup() { expect 200 "$(req POST $SO "$(jq -cn --arg w "$W" --arg c "$CP" --arg n "$PN" '{warehousePublicId:$w,clientPublicId:$c,deliveryMode:"PICKUP",lines:[{productPublicId:$n,quantity:1}]}')")"; }
request() { expect 200 "$(req POST "$SO/$1/request" '{}')"; }
ok "cliente $CP"

step "zona al crear y día al solicitar: Isla después del corte, Metro hoy, recogida sin zona"
DA=$(draft "$LI"); A=$(echo "$DA" | jq -r .publicId)
[[ "$(echo "$DA" | jq -r '[.dispatchZoneCode, .zoneGroupCode, (.dispatchDate|tostring), (.dispatchDay|tostring)] | join(" ")')" == "ZI$TS IS$TS null null" ]] || fail "borrador Isla: $(echo "$DA" | jq -c '{dispatchZoneCode,zoneGroupCode,dispatchDate,dispatchDay}')"
RA=$(request "$A")
[[ "$(echo "$RA" | jq -r '[.dispatchZoneCode, .zoneGroupCode, .zoneGroupCutoffTime, .dispatchDay, (.afterCutoff|tostring), (.dispatchZoneForced|tostring)] | join(" ")')" == "ZI$TS IS$TS 00:00 LATER true false" ]] \
  || fail "Isla solicitada: $(echo "$RA" | jq -c '{dispatchZoneCode,zoneGroupCode,zoneGroupCutoffTime,dispatchDate,dispatchDay,afterCutoff}')"
DAYA=$(echo "$RA" | jq -r .dispatchDate); [[ "$DAYA" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || fail "dispatchDate: $DAYA"
B=$(draft "$LM" | jq -r .publicId); RB=$(request "$B")
[[ "$(echo "$RB" | jq -r '[.dispatchZoneCode, .zoneGroupCode, (.zoneGroupCutoffTime|tostring), .dispatchDay, (.afterCutoff|tostring)] | join(" ")')" == "ZM$TS MT$TS null TODAY false" ]] \
  || fail "Metro solicitada: $(echo "$RB" | jq -c '{dispatchZoneCode,zoneGroupCode,zoneGroupCutoffTime,dispatchDate,dispatchDay,afterCutoff}')"
[[ "$(echo "$RB" | jq -r .dispatchDate)" < "$DAYA" ]] || fail "Metro sale antes que Isla: $(echo "$RB" | jq -r .dispatchDate) / $DAYA"
C=$(pickup | jq -r .publicId); RC=$(request "$C")
[[ "$(echo "$RC" | jq -r '[(.dispatchZoneCode|tostring), .dispatchDay] | join(" ")')" == "null TODAY" ]] || fail "recogida: $(echo "$RC" | jq -c '{dispatchZoneCode,dispatchDay}')"
ok "Isla sale $DAYA (después del corte); Metro hoy; recogida sin zona"

step "lista: zona, nivel, día y filtros (zoneGroupIds, zoneIds, noZone)"
has() { echo "$1" | jq -e --arg id "$2" '[.items[] | select(.publicId==$id)] | length == 1' >/dev/null; }
L=$(expect 200 "$(req GET "$SO?zoneGroupIds=$GIID&take=200")")
has "$L" "$A" || fail "el filtro por nivel Isla no trae la orden Isla"; has "$L" "$B" && fail "el filtro por nivel Isla trae la Metro"
echo "$L" | jq -e --arg id "$A" --arg z "ZI$TS" --arg d "$DAYA" '.items[] | select(.publicId==$id) | .dispatchZoneCode == $z and .dispatchDate == $d and .dispatchDay == "LATER" and .afterCutoff == true' >/dev/null \
  || fail "fila de la orden Isla: $(echo "$L" | jq -c --arg id "$A" '.items[] | select(.publicId==$id)')"
L=$(expect 200 "$(req GET "$SO?zoneIds=$ZM&take=200")"); has "$L" "$B" || fail "filtro por zona Metro"; has "$L" "$A" && fail "el filtro por zona Metro trae la Isla"
L=$(expect 200 "$(req GET "$SO?noZone=true&take=200")"); has "$L" "$C" || fail "filtro sin zona"; has "$L" "$A" && fail "sin zona trae la Isla"
L=$(expect 200 "$(req GET "$SO?zoneIds=$ZM&noZone=true&take=200")"); { has "$L" "$B" && has "$L" "$C"; } || fail "zona Metro o sin zona (cualquiera)"
ok "filtros"

step "zona forzada del cliente"
E=$(expect 400 "$(req PATCH /api/v1/clients/$CP/profile "{\"forcedDispatchZoneCode\":\"NO$TS\"}")"); msg "$E" "La zona de despacho «NO$TS» no existe o está inactiva."
echo "$E" | jq -e '.errors.forcedDispatchZoneCode' >/dev/null || fail "el 400 va en forcedDispatchZoneCode: $E"
CL=$(expect 200 "$(req PATCH /api/v1/clients/$CP/profile "{\"forcedDispatchZoneCode\":\"ZM$TS\"}")")
[[ "$(echo "$CL" | jq -r .forcedDispatchZoneCode)" == "ZM$TS" ]] || fail "zona forzada guardada: $(echo "$CL" | jq -c '{forcedDispatchZoneCode,forcedDispatchZoneName}')"
F=$(draft "$LI" | jq -r .publicId); RF=$(request "$F")
[[ "$(echo "$RF" | jq -r '[.dispatchZoneCode, (.dispatchZoneForced|tostring), .dispatchDay] | join(" ")')" == "ZM$TS true TODAY" ]] || fail "la forzada gana: $(echo "$RF" | jq -c '{dispatchZoneCode,dispatchZoneForced,dispatchDay}')"
[[ "$(expect 200 "$(req PATCH /api/v1/clients/$CP/profile '{"clearForcedDispatchZone":true}')" | jq -r .forcedDispatchZoneCode)" == "null" ]] || fail "quitar la zona forzada"
ok "400 con el mensaje exacto; la forzada gana (va a Isla y sale por Metro hoy); se quita"

step "cambiar el consignatario del borrador vuelve a calcular la zona"
G=$(draft "$LI" | jq -r .publicId)
[[ "$(expect 200 "$(req PATCH "$SO/$G" "{\"consigneePublicId\":\"$LM\"}")" | jq -r .dispatchZoneCode)" == "ZM$TS" ]] || fail "borrador con consignatario Metro"
ok "Isla → Metro"

step "«Asignar zona» pone la zona a las solicitadas sin tocar el día"
N=$(draft "$LN" | jq -r .publicId); RN=$(request "$N")
[[ "$(echo "$RN" | jq -r '.dispatchZoneCode|tostring')" == "null" ]] || fail "sin zona al solicitar: $(echo "$RN" | jq -c .dispatchZoneCode)"
DAYN=$(echo "$RN" | jq -r .dispatchDate)
expect 200 "$(req POST /api/v1/dispatch-zones/$ZI/members "{\"matchType\":\"MUNICIPALITY\",\"matchValue\":\"Nada $TS\"}")" >/dev/null
AS=$(expect 200 "$(req POST /api/v1/dispatch-zones/assign-orders '')")
echo "$AS" | jq -e '.salesOrdersAssigned >= 1 and (.salesOrdersExamined | type) == "number"' >/dev/null || fail "assign-orders: $AS"
GN=$(expect 200 "$(req GET "$SO/$N")")
[[ "$(echo "$GN" | jq -r '[.dispatchZoneCode, .dispatchDate] | join(" ")')" == "ZI$TS $DAYN" ]] || fail "zona puesta y día sin tocar: $(echo "$GN" | jq -c '{dispatchZoneCode,dispatchDate}') (antes $DAYN)"
ok "zona ZI$TS; el día sigue $DAYN"

step "D-11: con la exigencia de documento la recolección libre de un producto de cliente es 409; la de uno propio pasa"
# $PN es propio de la compañía; $PC es del cliente. Desde el 2026-12-21 la exigencia no aplica cuando TODAS las líneas son de productos propios.
PC=$(expect 200 "$(req POST /api/v1/products "{\"sku\":\"ZC$TS\",\"name\":\"Producto del cliente $TS\",\"ownerClientPublicId\":\"$CP\",\"purchaseCost\":2}")" | jq -r .product.publicId)
expect 200 "$(req POST /api/v1/inventory/adjustments "$(jq -cn --arg p "$PC" --arg w "$W" --argjson b "$BP" '{productPublicId:$p,warehousePublicId:$w,binId:$b,quantity:50,reason:"FOUND",notes:"humo zonas"}')")" >/dev/null
# collect PRODUCTO…: el cuerpo de la recolección libre, una pieza de cada uno
collect() { jq -cn --arg w "$W" '{warehousePublicId:$w,lines:[$ARGS.positional[] | {productPublicId:.,quantity:1}]}' --args "$@"; }
expect 200 "$(req PUT /api/v1/tenant/settings '{"dispatchRequirement":"SALES_ORDER"}')" >/dev/null
for PB in "$(collect "$PC")" "$(collect "$PN" "$PC")"; do
  E=$(expect 409 "$(req POST /api/v1/pick-batches "$PB")"); msg "$E" "$COLLECT_BLOCKED"
  E=$(expect 409 "$(req POST /api/v1/pick-batches/collect-and-pack "$(echo "$PB" | jq -c --arg c "$CP" --arg l "$LI" '. + {pack:{order:{clientPublicId:$c,consigneeLocationPublicId:$l,serviceType:"STANDARD",packages:[{pieces:1,packageType:"BOX"}]}}}')")")
  msg "$E" "$COLLECT_BLOCKED"
done
PO=$(expect 200 "$(req POST /api/v1/pick-batches "$(collect "$PN")")")
[[ "$(echo "$PO" | jq -r .statusCode)" == "COLLECTED" ]] || fail "recolectar el producto propio sin documento: $PO"
expect 200 "$(req PUT /api/v1/tenant/settings "{\"dispatchRequirement\":\"$REQ0\"}")" >/dev/null
ok "producto de cliente (solo y mezclado): recolectar y recolectar-y-empacar 409 con el mensaje exacto; solo el propio: recolectado; exigencia de vuelta a $REQ0"

step "limpieza: modo de despacho como estaba, zonas y niveles inactivos"
[[ "$(expect 200 "$(req PUT /api/v1/tenant/settings "{\"salesDispatchMode\":\"$MODE0\"}")" | jq -r .salesDispatchMode)" == "$MODE0" ]] || fail "volver a $MODE0"
for z in "$ZI" "$ZM"; do expect 200 "$(req POST /api/v1/dispatch-zones/$z/deactivate '')" >/dev/null; done
for g in "$GIID" "$GMID"; do expect 200 "$(req POST /api/v1/zone-groups/$g/deactivate '')" >/dev/null; done
ok "modo $MODE0; zonas y niveles del humo inactivos"

printf '\n\033[1;32mHumo del despacho por orden: zonas con hora de corte y día de despacho (Lote 263): todo bien.\033[0m\n'
