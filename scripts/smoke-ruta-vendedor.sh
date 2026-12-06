#!/usr/bin/env bash
# Prueba de humo de la ruta del vendedor en campo (Lote 256) contra un API levantado: jornada completa por el API como lo hace la app móvil (abrir TRACK,
# lote de puntos con inválidos y repetidos, «Llegué a un cliente» MANUAL que actualiza la ubicación del cliente, SUGGESTED que no, salida marcada, cerrar,
# clientes cercanos, segunda jornada CHECKIN), una orden de venta del vendedor ese día, el informe de Análisis de ventas (días, detalle de la jornada y
# cobertura), la jornada ajena (404), coordenadas inválidas (400), permisos (sales.fieldtrack y sales.analysis.view), período inválido y otra compañía.
# Cada mensaje de error se compara con el texto exacto (X-Lang: es).
# NUNCA contra Brevo ni correo real: se NIEGA a correr si el canal EMAIL está configurado y no es local (buzón). No verifica correos. Solo contra un API en
# Development, nunca contra TEST ni producción: crea datos con el sufijo $TS (ruta, representante, usuarios, clientes, almacén, producto, orden) y no los borra.
# Requiere: curl, jq, date de GNU. Uso: scripts/smoke-ruta-vendedor.sh [base_url]   (API de pruebas: scripts/api-para-pruebas.ps1, con Auth__Onboarding__Enabled=false)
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
SA=/api/v1/sales-analysis
SF=/api/v1/sales-field
TS=$(date +%s)
# hora ISO UTC de un instante en segundos de época
iso() { date -u -d "@$1" +%Y-%m-%dT%H:%M:%SZ; }

step "login"
TOKEN=$(expect 200 "$(req POST /api/v1/auth/login "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"deviceInfo\":\"smoke-ruta-vendedor\"}")" | jq -r .tokens.accessToken); ok "token"
ME=$(expect 200 "$(req GET /api/v1/me)"); TID=$(echo "$ME" | jq -r .tenantId); ADMIN=$(echo "$ME" | jq -r .userId)
[[ "$ADMIN" =~ ^[0-9]+$ ]] || fail "no se pudo leer el id del administrador en /me: $ME"; ok "administrador $ADMIN"

step "guarda de correo: nunca contra Brevo"
CH=$(expect 200 "$(req GET /api/v1/notifications/channels)")
EMAIL_CONF=$(echo "$CH" | jq -r '[.[] | select(.channel=="EMAIL")][0].isConfigured // false')
EMAIL_LOCAL=$(echo "$CH" | jq -r '[.[] | select(.channel=="EMAIL")][0].isLocal // false')
if [[ "$EMAIL_CONF" == "true" && "$EMAIL_LOCAL" != "true" ]]; then fail "el API tiene correo real (Brevo): esta prueba no corre así; levante el API sin llave (scripts/api-para-pruebas.ps1)"; fi
ok "sin correo real"

# SALES_ORDERS viene apagado en una base recién creada y solo el administrador de la plataforma lo enciende (con reautenticación). Encenderlo otra vez no hace daño.
PEMAIL="${TEIKEM_PLATFORM_EMAIL:-teikem+support@cerevelo.com}"; PPASS="${TEIKEM_PLATFORM_PASSWORD:-$PASS}"
platform_token() { # tenantId -> token de la plataforma reautenticado en esa compañía
  local t; t=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$PEMAIL\",\"password\":\"$PPASS\",\"tenantId\":$1,\"deviceInfo\":\"smoke-ruta-vendedor\"}")" | jq -r .tokens.accessToken)
  expect 200 "$(req POST /api/v1/auth/reauth "{\"password\":\"$PPASS\"}" "$t")" | jq -r .accessToken; }
step "módulo SALES_ORDERS encendido"
PTOK=$(platform_token "$TID")
expect 200 "$(req PUT /api/v1/modules/SALES_ORDERS '{"isEnabled":true}' "$PTOK")" | jq -e '.[] | select(.key=="SALES_ORDERS") | .isEnabled' >/dev/null || fail "encender SALES_ORDERS"
ok "SALES_ORDERS encendido"

step "vendedor con sales.fieldtrack y un usuario sin él (ni el informe)"
RN="Campo $TS"
expect 200 "$(req POST /api/v1/roles "{\"name\":\"$RN\",\"permissions\":[\"sales.view\",\"sales.create\",\"sales.fieldtrack\"]}")" >/dev/null
RN3="Solo ventas $TS"
expect 200 "$(req POST /api/v1/roles "{\"name\":\"$RN3\",\"permissions\":[\"sales.view\"]}")" >/dev/null
U2EMAIL="campo$TS@teikem.local"; U3EMAIL="sincampo$TS@teikem.local"
U2=$(expect 200 "$(req POST /api/v1/users "{\"email\":\"$U2EMAIL\",\"fullName\":\"Vendedora Campo $TS\",\"password\":\"$PASS\",\"roles\":[\"$RN\"]}")" | jq -r .user.id)
U3=$(expect 200 "$(req POST /api/v1/users "{\"email\":\"$U3EMAIL\",\"fullName\":\"Sin Campo $TS\",\"password\":\"$PASS\",\"roles\":[\"$RN3\"]}")" | jq -r .user.id)
T2=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$U2EMAIL\",\"password\":\"$PASS\",\"deviceInfo\":\"smoke-ruta-vendedor\"}")" | jq -r .tokens.accessToken)
T3=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$U3EMAIL\",\"password\":\"$PASS\",\"deviceInfo\":\"smoke-ruta-vendedor\"}")" | jq -r .tokens.accessToken)
ok "vendedora $U2 y usuario sin permiso $U3"

step "ruta, representante de la vendedora y cuatro clientes asignados"
ROUTE=$(expect 200 "$(req POST $SA/routes "{\"name\":\"Campo$TS\"}")" | jq -r .id)
OTHER_ROUTE=$(expect 200 "$(req POST $SA/routes "{\"name\":\"Otra$TS\"}")" | jq -r .id)
REP=$(expect 200 "$(req POST $SA/reps "{\"name\":\"Rep Campo $TS\",\"routeId\":$ROUTE,\"userId\":$U2}")" | jq -r .id)
mkclient() { expect 200 "$(req POST /api/v1/clients "{\"name\":\"$1 $TS\",\"contract\":{\"startDate\":\"2026-01-01\"}}")"; }
CA=$(mkclient "Farmacia Alfa"); CB=$(mkclient "Colmado Beta"); CC=$(mkclient "Farmacia Gama"); CD=$(mkclient "Colmado Delta")
CAI=$(echo "$CA" | jq -r .id); CBI=$(echo "$CB" | jq -r .id); CCI=$(echo "$CC" | jq -r .id); CDI=$(echo "$CD" | jq -r .id)
CAP=$(echo "$CA" | jq -r .publicId); CBP=$(echo "$CB" | jq -r .publicId); CCP=$(echo "$CC" | jq -r .publicId); CDP=$(echo "$CD" | jq -r .publicId)
expect 200 "$(req POST $SA/clients/assign-rep "{\"clientIds\":[$CAI,$CBI,$CCI,$CDI],\"repId\":$REP}")" | jq -e '.updated==4' >/dev/null || fail "asignar los clientes al representante"
ok "ruta $ROUTE, representante $REP, clientes asignados"

step "permisos de la app: sin sales.fieldtrack 403"
expect 403 "$(req GET $SF/config '' "$T3")" >/dev/null
expect 403 "$(req POST $SF/sessions '{"mode":"TRACK"}' "$T3")" >/dev/null
CFG=$(expect 200 "$(req GET $SF/config '' "$T2")")
echo "$CFG" | jq -e '.maxPointsPerBatch==200 and .nearbyRadiusMeters>0 and .retentionDays>0' >/dev/null || fail "config: $CFG"
expect 200 "$(req GET $SF/sessions/current '' "$T2")" | jq -e '.active==false' >/dev/null || fail "la vendedora nueva no debía tener jornada abierta"
ok "403 sin el permiso; config y sin jornada abierta"

step "abrir jornada TRACK (validaciones de modo y ubicación)"
msg "$(expect 400 "$(req POST $SF/sessions '{"mode":"WALK"}' "$T2")")" "El modo de la jornada debe ser TRACK (persígueme) o CHECKIN (solo llegadas)."
msg "$(expect 400 "$(req POST $SF/sessions '{"mode":"TRACK","lat":95,"lng":-66.1}' "$T2")")" "La ubicación no es válida: la latitud va de -90 a 90 y la longitud de -180 a 180."
S1J=$(expect 200 "$(req POST $SF/sessions '{"mode":"track","lat":18.4660,"lng":-66.1062}' "$T2")")
S1=$(echo "$S1J" | jq -r .publicId); START=$(echo "$S1J" | jq -r .startedAtUtc)
echo "$S1J" | jq -e '.mode=="TRACK" and .isOpen==true' >/dev/null || fail "jornada: $S1J"
E0=$(date -u -d "${START%%.*}Z" +%s)
expect 200 "$(req GET $SF/sessions/current '' "$T2")" | jq -e --arg s "$S1" '.active==true and .session.publicId==$s' >/dev/null || fail "jornada abierta en /current"
ok "jornada $S1 abierta a las $START"

step "puntos del camino: 15 válidos, 1 fuera de rango, 1 repetido; más de 200 = 400"
# una línea de ~1 km de Alfa a Gama en 100 s (el primer punto un minuto antes del inicio: lo admite la tolerancia del reloj)
PTS=$(jq -cn --argjson e "$E0" '[range(0;15) as $i | {capturedAtUtc: (($e - 60 + $i*7) | todate), lat: (18.4660 - $i*0.0005), lng: (-66.1062 + $i*0.0004), accuracyM: 8, speedMps: 3}]')
BAD=$(jq -cn --argjson e "$E0" '{capturedAtUtc: (($e + 5) | todate), lat: 95, lng: -66.1}')
DUP=$(echo "$PTS" | jq -c '.[3]')
R=$(expect 200 "$(req POST $SF/sessions/$S1/pings "$(jq -cn --argjson p "$PTS" --argjson b "$BAD" --argjson d "$DUP" '{points: ($p + [$b, $d])}')" "$T2")")
echo "$R" | jq -e '.accepted==15 and .invalid==1 and .duplicates==1' >/dev/null || fail "lote de puntos: $R"
expect 200 "$(req POST $SF/sessions/$S1/pings "$(jq -cn --argjson p "$PTS" '{points:$p}')" "$T2")" | jq -e '.accepted==0 and .duplicates==15' >/dev/null || fail "reenviar el lote debía dar todo repetido"
BIG=$(jq -cn --argjson e "$E0" '{points: [range(0;201) as $i | {capturedAtUtc: (($e + $i) | todate), lat: 18.46, lng: -66.1}]}')
msg "$(expect 400 "$(req POST $SF/sessions/$S1/pings "$BIG" "$T2")")" "Máximo 200 puntos por envío."
ok "15 aceptados, inválido y repetido descartados, tope de 200"

step "visitas: MANUAL actualiza la ubicación del cliente, SUGGESTED no; salida marcada"
msg "$(expect 400 "$(req POST $SF/sessions/$S1/visits "{\"lat\":18.466,\"lng\":-66.106}" "$T2")")" "Escoge el cliente de la visita."
msg "$(expect 400 "$(req POST $SF/sessions/$S1/visits "{\"clientId\":\"$CAP\",\"lat\":18.466,\"lng\":-200}" "$T2")")" "La ubicación no es válida: la latitud va de -90 a 90 y la longitud de -180 a 180."
msg "$(expect 400 "$(req POST $SF/sessions/$S1/visits "{\"clientId\":\"$CAP\"}" "$T2")")" "La ubicación es obligatoria (latitud y longitud)."
msg "$(expect 400 "$(req POST $SF/sessions/$S1/visits "{\"clientId\":\"$CAP\",\"lat\":18.466,\"lng\":-66.106,\"source\":\"AUTO\"}" "$T2")")" "El origen de la visita debe ser MANUAL o SUGGESTED."
msg "$(expect 400 "$(req POST $SF/sessions/$S1/visits "{\"clientId\":\"$CAP\",\"lat\":18.466,\"lng\":-66.106,\"arrivedAtUtc\":\"$(iso $((E0 + 3600)))\"}" "$T2")")" "La hora de llegada no puede ser futura."
V1=$(expect 200 "$(req POST $SF/sessions/$S1/visits "{\"clientId\":\"$CAP\",\"lat\":18.4655,\"lng\":-66.1058,\"accuracyM\":6,\"source\":\"MANUAL\",\"arrivedAtUtc\":\"$(iso $((E0 + 2)))\",\"note\":\"Pidió el catálogo\"}" "$T2")")
echo "$V1" | jq -e '.clientLocationUpdated==true and .distanceToClientM==null and .source=="MANUAL"' >/dev/null || fail "visita 1: $V1"
V2=$(expect 200 "$(req POST $SF/sessions/$S1/visits "{\"clientId\":\"$CBP\",\"lat\":18.4625,\"lng\":-66.1034,\"source\":\"SUGGESTED\",\"arrivedAtUtc\":\"$(iso $((E0 + 15)))\"}" "$T2")")
echo "$V2" | jq -e '.clientLocationUpdated==false and .source=="SUGGESTED"' >/dev/null || fail "visita 2: $V2"
V3=$(expect 200 "$(req POST $SF/sessions/$S1/visits "{\"clientId\":\"$CCP\",\"lat\":18.4595,\"lng\":-66.1010,\"source\":\"MANUAL\",\"arrivedAtUtc\":\"$(iso $((E0 + 28)))\"}" "$T2")")
V3ID=$(echo "$V3" | jq -r .publicId)
# repetir la misma llegada no duplica (idempotente por cliente y hora)
expect 200 "$(req POST $SF/sessions/$S1/visits "{\"clientId\":\"$CCP\",\"lat\":18.4595,\"lng\":-66.1010,\"source\":\"MANUAL\",\"arrivedAtUtc\":\"$(iso $((E0 + 28)))\"}" "$T2")" | jq -e --arg v "$V3ID" '.publicId==$v' >/dev/null || fail "la visita repetida debía devolver la misma"
msg "$(expect 400 "$(req POST $SF/sessions/$S1/visits/$V3ID/leave "{\"leftAtUtc\":\"$(iso $((E0 + 10)))\"}" "$T2")")" "La hora de salida no puede ser anterior a la llegada."
expect 200 "$(req POST $SF/sessions/$S1/visits/$V3ID/leave "{\"leftAtUtc\":\"$(iso $((E0 + 36)))\"}" "$T2")" | jq -e '.leftAtUtc != null' >/dev/null || fail "marcar la salida"
msg "$(expect 409 "$(req POST $SF/sessions/$S1/visits/$V3ID/leave "{\"leftAtUtc\":\"$(iso $((E0 + 40)))\"}" "$T2")")" "Ya se marcó la salida de esta visita."
ok "tres visitas (MANUAL, SUGGESTED, MANUAL con salida) con sus validaciones"

step "clientes cercanos"
NB=$(expect 200 "$(req GET "$SF/nearby?lat=18.4656&lng=-66.1058" '' "$T2")")
echo "$NB" | jq -e --arg c "$CAP" '[.[] | select(.publicId==$c and .distanceM < 75)] | length==1' >/dev/null || fail "Alfa debía salir cerca (su ubicación la puso la visita MANUAL): $NB"
echo "$NB" | jq -e --arg c "$CBP" '[.[] | select(.publicId==$c)] | length==0' >/dev/null || fail "Beta (SUGGESTED, sin ubicación) no debía salir: $NB"
msg "$(expect 400 "$(req GET "$SF/nearby?lat=91&lng=-66.1" '' "$T2")")" "La ubicación no es válida: la latitud va de -90 a 90 y la longitud de -180 a 180."
ok "nearby con la ubicación actualizada"

step "jornada ajena: 404 para otro usuario"
expect 404 "$(req POST $SF/sessions/$S1/pings "$(jq -cn --argjson p "$PTS" '{points:$p}')")" >/dev/null
expect 404 "$(req POST $SF/sessions/$S1/end '{}')" >/dev/null
ok "el administrador no toca la jornada de la vendedora"

step "orden de venta de la vendedora ese día (para el informe)"
W=$(expect 200 "$(req POST /api/v1/warehouses "{\"code\":\"V$TS\",\"name\":\"Campo $TS\"}")" | jq -r .warehouse.publicId)
ZP=$(expect 200 "$(req POST "/api/v1/warehouses/$W/zones" '{"code":"PCK","name":"Picking","zoneType":"PICKING"}')" | jq -r .id)
BP=$(expect 200 "$(req POST "/api/v1/warehouses/$W/bins" "{\"zoneId\":$ZP,\"code\":\"P-01\"}")" | jq -r .id)
PN=$(expect 200 "$(req POST /api/v1/products "{\"sku\":\"FV$TS\",\"name\":\"Producto campo $TS\",\"purchaseCost\":2,\"salePrice\":7}")" | jq -r .product.publicId)
expect 200 "$(req POST /api/v1/inventory/adjustments "$(jq -cn --arg p "$PN" --arg w "$W" --argjson b "$BP" '{productPublicId:$p,warehousePublicId:$w,binId:$b,quantity:50,reason:"FOUND",notes:"humo ruta del vendedor"}')")" >/dev/null
O=$(expect 200 "$(req POST /api/v1/sales-orders "$(jq -cn --arg w "$W" --arg c "$CCP" --arg n "$PN" '{warehousePublicId:$w,clientPublicId:$c,lines:[{productPublicId:$n,quantity:3}]}')" "$T2")")
OID=$(echo "$O" | jq -r .publicId)
expect 200 "$(req POST /api/v1/sales-orders/$OID/request '' "$T2")" >/dev/null
ok "orden $OID solicitada por la vendedora"

step "cerrar la jornada (después de la última salida) y lo que pasa con una jornada cerrada"
NOW=$(date -u +%s); WAIT=$((E0 + 42 - NOW)); if (( WAIT > 0 )); then echo "   espera ${WAIT}s para cerrar después de la última salida"; sleep "$WAIT"; fi
msg "$(expect 400 "$(req POST $SF/sessions/$S1/end '{"lat":18.4,"lng":500}' "$T2")")" "La ubicación no es válida: la latitud va de -90 a 90 y la longitud de -180 a 180."
END1=$(expect 200 "$(req POST $SF/sessions/$S1/end '{"lat":18.4594,"lng":-66.1009}' "$T2")")
echo "$END1" | jq -e '.isOpen==false and .endReason=="USER" and (.visits | length)==3 and .pingCount==15' >/dev/null || fail "cerrar: $END1"
expect 200 "$(req POST $SF/sessions/$S1/end '{}' "$T2")" | jq -e --arg e "$(echo "$END1" | jq -r .endedAtUtc)" '.endedAtUtc==$e' >/dev/null || fail "cerrar otra vez no debía cambiar nada"
msg "$(expect 409 "$(req POST $SF/sessions/$S1/visits "{\"clientId\":\"$CDP\",\"lat\":18.45,\"lng\":-66.09}" "$T2")")" "La jornada ya está cerrada."
expect 200 "$(req GET "$SF/sessions?take=5" '' "$T2")" | jq -e --arg s "$S1" '[.[] | select(.publicId==$s and .visitCount==3 and .clientCount==3)] | length==1' >/dev/null || fail "historial propio"
ok "cerrada (USER), idempotente, sin visitas nuevas sin hora"

step "segunda jornada CHECKIN (queda abierta)"
S2=$(expect 200 "$(req POST $SF/sessions '{"mode":"CHECKIN"}' "$T2")" | jq -r .publicId)
expect 200 "$(req POST $SF/sessions/$S2/visits "{\"clientId\":\"$CAP\",\"lat\":18.4657,\"lng\":-66.1056}" "$T2")" | jq -e '.distanceToClientM != null and .distanceToClientM < 75 and .clientLocationUpdated==true' >/dev/null || fail "visita CHECKIN con distancia a la ubicación anterior"
expect 200 "$(req GET $SF/sessions/current '' "$T2")" | jq -e --arg s "$S2" '.active==true and .session.publicId==$s and .session.mode=="CHECKIN"' >/dev/null || fail "jornada CHECKIN abierta"
ok "jornada $S2 abierta"

step "informe: jornadas del período"
expect 403 "$(req GET "$SA/field/days" '' "$T3")" >/dev/null
expect 403 "$(req GET "$SA/field/days" '' "$T2")" >/dev/null
D=$(expect 200 "$(req GET "$SA/field/days?userId=$U2")")
echo "$D" | jq -e --arg s1 "$S1" --arg s2 "$S2" --argjson r "$ROUTE" '
  ([.rows[] | select(.sessionPublicId==$s1 and .mode=="TRACK" and .isOpen==false and .endReason=="USER" and .visitCount==3 and .clientCount==3 and .locationsUpdated==2
     and .km > 0 and .kmEstimated==false and .orderCount==1 and .orderTotal > 0 and .salesRouteId==$r and .fieldMinutes >= .visitMinutes)] | length==1)
  and ([.rows[] | select(.sessionPublicId==$s2 and .mode=="CHECKIN" and .isOpen==true and .visitCount==1)] | length==1)
  and .totals.sessions==2 and .totals.sellers==1 and .totals.visitCount==4 and .totals.clientCount==3' >/dev/null || fail "days: $(echo "$D" | jq -c '{rows:[.rows[]|{sessionPublicId,mode,isOpen,visitCount,clientCount,locationsUpdated,km,kmEstimated,orderCount,orderTotal,salesRouteId}],totals}')"
expect 200 "$(req GET "$SA/field/days")" | jq -e --argjson u "$U2" '[.sellers[] | select(.userId==$u)] | length==1' >/dev/null || fail "la vendedora debía salir en el filtro de vendedores"
expect 200 "$(req GET "$SA/field/days?userId=$U2&salesRouteId=$ROUTE")" | jq -e '(.rows | length)==2' >/dev/null || fail "filtro por la ruta de la vendedora"
expect 200 "$(req GET "$SA/field/days?userId=$U2&salesRouteId=$OTHER_ROUTE")" | jq -e '(.rows | length)==0' >/dev/null || fail "filtro por otra ruta debía quedar vacío"
msg "$(expect 400 "$(req GET "$SA/field/days?from=2026-12-10&to=2026-12-01")")" "La fecha «desde» no puede ser posterior a «hasta»."
msg "$(expect 400 "$(req GET "$SA/field/days?from=2025-01-01&to=2026-12-31")")" "El período del informe puede ser de hasta 366 días."
ok "jornadas con km, minutos, órdenes y totales; filtros y período validados"

step "informe: detalle de la jornada"
SR=$(expect 200 "$(req GET "$SA/field/sessions/$S1")")
echo "$SR" | jq -e --arg c "$CCP" '
  (.visits | length)==3 and ([.visits[].seq] == [1,2,3])
  and .visits[0].source=="MANUAL" and .visits[0].clientLocationUpdated==true and .visits[0].note=="Pidió el catálogo"
  and .visits[1].source=="SUGGESTED" and .visits[1].clientLocationUpdated==false
  and .visits[2].leftEstimated==false and .visits[2].clientPublicId==$c and .visits[2].orderCount==1 and .visits[2].orderTotal > 0
  and (.path | length)==15 and .pathPointCount==15 and .pathReduced==false and .header.visitCount==3' >/dev/null || fail "detalle: $(echo "$SR" | jq -c '{visits:[.visits[]|{seq,source,clientLocationUpdated,leftEstimated,orderCount}],n:(.path|length),pathPointCount}')"
expect 404 "$(req GET "$SA/field/sessions/00000000-0000-0000-0000-000000000001")" >/dev/null
expect 403 "$(req GET "$SA/field/sessions/$S1" '' "$T3")" >/dev/null
ok "visitas en orden con origen, ubicación actualizada, salida y orden atribuida; camino; 404 y 403"

step "informe: cobertura"
CV=$(expect 200 "$(req GET "$SA/field/coverage?userId=$U2")")
echo "$CV" | jq -e --argjson u "$U2" --arg d "$CDP" '
  ([.sellers[] | select(.userId==$u and .assignedClients==4 and .visitedClients==3 and .missingClients==1 and .coveragePct==75
     and ([.notVisited[] | select(.clientPublicId==$d and .lastVisitAtUtc==null and .hasLocation==false)] | length==1))] | length==1)
  and .totals.assignedClients==4 and .totals.missingClients==1' >/dev/null || fail "cobertura: $CV"
expect 403 "$(req GET "$SA/field/coverage" '' "$T3")" >/dev/null
ok "4 asignados, 3 visitados, falta Delta (nunca visitado)"

step "otra compañía: la jornada no existe para ella"
BADM="adminruta$TS@smoke.local"; BPASS="Smoke_Admin_2026!"
expect 200 "$(req POST /api/v1/platform/tenants "{\"name\":\"Tenant Ruta $TS\",\"phoneNumber\":\"787-555-0100\",\"address\":{\"line1\":\"Calle Smoke 1\",\"city\":\"San Juan\"},\"modules\":[\"CATALOG\"],\"adminEmail\":\"$BADM\",\"adminFullName\":\"Admin Ruta\",\"adminPassword\":\"$BPASS\",\"mfaRequired\":false}" "$PTOK")" >/dev/null
TB=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$BADM\",\"password\":\"$BPASS\"}")" | jq -r .tokens.accessToken)
expect 403 "$(req GET "$SA/field/sessions/$S1" '' "$TB")" >/dev/null; ok "módulo SALES_ORDERS apagado: 403"
TBID=$(expect 200 "$(req GET /api/v1/me '' "$TB")" | jq -r .tenantId)
PTOKB=$(platform_token "$TBID")
# SALES_ORDERS depende de otros módulos (el API dice cuál falta: «'X' depende de 'Y'»): se encienden de a uno hasta que entra
MOD=SALES_ORDERS
for _ in 1 2 3 4 5 6; do
  R=$(req PUT /api/v1/modules/$MOD '{"isEnabled":true}' "$PTOKB"); C=$(echo "$R" | tail -n1)
  [[ "$C" == "200" && "$MOD" == "SALES_ORDERS" ]] && break
  if [[ "$C" == "200" ]]; then MOD=SALES_ORDERS; continue; fi
  DEP=$(echo "$R" | sed '$d' | jq -r '.title' | sed -n "s/.*depende de '\([A-Z_]*\)'.*/\1/p"); [[ -n "$DEP" ]] || fail "no se pudo encender $MOD: $R"
  MOD=$DEP
done
[[ "$C" == "200" && "$MOD" == "SALES_ORDERS" ]] || fail "SALES_ORDERS no quedó encendido en la compañía nueva: $R"
expect 404 "$(req GET "$SA/field/sessions/$S1" '' "$TB")" >/dev/null
expect 200 "$(req GET "$SA/field/days?userId=$U2" '' "$TB")" | jq -e '(.rows | length)==0 and (.sellers | length)==0' >/dev/null || fail "la otra compañía no debía ver jornadas"
ok "404 del detalle y nada en las jornadas de la otra compañía"

printf '\n\033[1;32mHumo de la ruta del vendedor: todo en orden\033[0m\n'
