#!/usr/bin/env bash
# Prueba de humo de cuentas por cobrar y morosidad (Lote 257) contra un API levantado: facturas de venta de Teikem hechas por el API (orden → despacho → corrida de
# facturación), un reporte «Facturas abiertas» de QuickBooks SINTÉTICO generado aquí (nombres inventados, números 2025-9xxx; nunca datos reales de clientes) que se
# importa en simulación (no escribe nada) y en confirmación, los lotes, el informe por cliente y por ruta, el detalle y el resumen del cliente, las pendientes, el enlace
# a mano de un nombre sin emparejar, los ajustes de la compañía (validación y los deja como estaban), la excepción por cliente, el bloqueo de la orden de venta (422
# overdue_blocked con su mensaje, en la disponibilidad y al solicitar), el aviso WARN que deja seguir, la autorización con overrideOverdue (403 sin el permiso
# orders.overdue_override, 200 con él) y los 400 de archivo inválido. Cada mensaje de error se compara con el texto exacto (X-Lang: es).
# NUNCA contra Brevo ni correo real: se NIEGA a correr si el canal EMAIL está configurado y no es local (buzón). No verifica correos. Solo contra un API en
# Development, nunca contra TEST ni producción: crea datos con el sufijo $TS (almacén, producto, clientes, órdenes, facturas, rol, usuario) y no los borra; confirma un
# reporte de cobros (pasa a ser la foto vigente de la compañía de prueba); los ajustes del bloqueo de la compañía los deja como los encontró.
# Requiere: curl, jq, iconv, date de GNU. Uso: scripts/smoke-cuentas-por-cobrar.sh [base_url]   (API de pruebas: scripts/api-para-pruebas.ps1, con Auth__Onboarding__Enabled=false)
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
# import ARCHIVO [CAMPOS…]: POST multipart a /receivables/import con el campo «file» y los campos de formulario que se pasen (dryRun=false, markToConfirmAsPaid=…)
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
# día de la compañía de prueba (Puerto Rico) y días antes, en ISO y en el formato del reporte (MM/DD/AAAA)
HOY=$(TZ=America/Puerto_Rico date +%F)
dago() { TZ=America/Puerto_Rico date -d "$HOY -$1 day" +%F; }
mdy()  { TZ=America/Puerto_Rico date -d "$HOY -$1 day" +%m/%d/%Y; }

step "login"
TOKEN=$(expect 200 "$(req POST /api/v1/auth/login "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"deviceInfo\":\"smoke-cuentas-por-cobrar\"}")" | jq -r .tokens.accessToken)
# aprobar la corrida de facturación exige verificación reciente (AAL2): se reautentica y se sigue con ese token
TOKEN=$(expect 200 "$(req POST /api/v1/auth/reauth "{\"password\":\"$PASS\"}")" | jq -r .accessToken); ok "token (reautenticado)"
ME=$(expect 200 "$(req GET /api/v1/me)"); TID=$(echo "$ME" | jq -r .tenantId)

step "guarda de correo: nunca contra Brevo"
CH=$(expect 200 "$(req GET /api/v1/notifications/channels)")
EMAIL_CONF=$(echo "$CH" | jq -r '[.[] | select(.channel=="EMAIL")][0].isConfigured // false')
EMAIL_LOCAL=$(echo "$CH" | jq -r '[.[] | select(.channel=="EMAIL")][0].isLocal // false')
if [[ "$EMAIL_CONF" == "true" && "$EMAIL_LOCAL" != "true" ]]; then fail "el API tiene correo real (Brevo): esta prueba no corre así; levante el API sin llave (scripts/api-para-pruebas.ps1)"; fi
ok "sin correo real"

# SALES_ORDERS y BILLING los enciende solo el administrador de la plataforma (con reautenticación). Encenderlos otra vez no hace daño.
PEMAIL="${TEIKEM_PLATFORM_EMAIL:-teikem+support@cerevelo.com}"; PPASS="${TEIKEM_PLATFORM_PASSWORD:-$PASS}"
platform_token() { # tenantId -> token de la plataforma reautenticado en esa compañía
  local t; t=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$PEMAIL\",\"password\":\"$PPASS\",\"tenantId\":$1,\"deviceInfo\":\"smoke-cuentas-por-cobrar\"}")" | jq -r .tokens.accessToken)
  expect 200 "$(req POST /api/v1/auth/reauth "{\"password\":\"$PPASS\"}" "$t")" | jq -r .accessToken; }
# set_module TOKEN MÓDULO: lo enciende y, si el API dice que depende de otro («'X' depende de 'Y'»), enciende ese antes
set_module() {
  local ptok=$1 target=$2 mod=$2 r c dep
  for _ in 1 2 3 4 5 6; do
    r=$(req PUT /api/v1/modules/$mod '{"isEnabled":true}' "$ptok"); c=$(echo "$r" | tail -n1)
    if [[ "$c" == "200" ]]; then [[ "$mod" == "$target" ]] && return 0; mod=$target; continue; fi
    dep=$(echo "$r" | sed '$d' | jq -r '.title' | sed -n "s/.*depende de '\([A-Z_]*\)'.*/\1/p"); [[ -n "$dep" ]] || fail "no se pudo encender $mod: $r"
    mod=$dep
  done
  fail "$target no quedó encendido: $r"; }
step "módulos SALES_ORDERS y BILLING encendidos"
PTOK=$(platform_token "$TID"); set_module "$PTOK" SALES_ORDERS; set_module "$PTOK" BILLING; ok "SALES_ORDERS y BILLING"

step "preparar: almacén con existencia, producto, ruta y tres clientes (nombres inventados)"
W=$(expect 200 "$(req POST /api/v1/warehouses "{\"code\":\"CXC$TS\",\"name\":\"Cobros $TS\"}")" | jq -r .warehouse.publicId)
ZP=$(expect 200 "$(req POST "/api/v1/warehouses/$W/zones" '{"code":"PCK","name":"Picking","zoneType":"PICKING"}')" | jq -r .id)
BP=$(expect 200 "$(req POST "/api/v1/warehouses/$W/bins" "{\"zoneId\":$ZP,\"code\":\"P-01\"}")" | jq -r .id)
P=$(expect 200 "$(req POST /api/v1/products "{\"sku\":\"CXC$TS\",\"name\":\"Tiras de humo $TS\",\"purchaseCost\":2,\"salePrice\":10}")" | jq -r .product.publicId)
expect 200 "$(req POST /api/v1/inventory/adjustments "$(jq -cn --arg p "$P" --arg w "$W" --argjson b "$BP" '{productPublicId:$p,warehousePublicId:$w,binId:$b,quantity:500,reason:"FOUND",notes:"humo cuentas por cobrar"}')")" >/dev/null
SA=/api/v1/sales-analysis
ROUTE=$(expect 200 "$(req POST $SA/routes "{\"name\":\"Cobros $TS\"}")" | jq -r .id)
mkclient() { expect 200 "$(req POST /api/v1/clients "{\"name\":\"$1\",\"paymentTerm\":\"NET30\",\"contract\":{\"startDate\":\"2026-01-01\"}}")"; }
NA="Farmacia Humo Alfa $SFX"; NB="Colmado Humo Beta $SFX"; NC="Botica Humo Gama $SFX"
CA=$(mkclient "$NA"); CB=$(mkclient "$NB"); CC=$(mkclient "$NC")
A=$(echo "$CA" | jq -r .publicId); B=$(echo "$CB" | jq -r .publicId); C=$(echo "$CC" | jq -r .publicId)
AID=$(echo "$CA" | jq -r .id); CID=$(echo "$CC" | jq -r .id)
for cid in "$AID" "$(echo "$CB" | jq -r .id)"; do expect 200 "$(req PUT $SA/clients/$cid/sales "{\"routeId\":$ROUTE}")" >/dev/null; done
ok "almacén $W, producto con 500, ruta $ROUTE, clientes $NA / $NB / $NC"

# ---------------------------------------------------------------- facturas de Teikem
mkorder() { # CLIENTE CANTIDAD -> publicId solicitado y despachado
  local id ln; id=$(expect 200 "$(req POST /api/v1/sales-orders "$(jq -cn --arg w "$W" --arg c "$1" --arg p "$P" --argjson q "$2" '{warehousePublicId:$w,clientPublicId:$c,lines:[{productPublicId:$p,quantity:$q}]}')")" | jq -r .publicId)
  expect 200 "$(req POST /api/v1/sales-orders/$id/request)" >/dev/null
  ln=$(expect 200 "$(req GET /api/v1/sales-orders/$id)" | jq -r '.lines[0].id')
  expect 200 "$(req POST /api/v1/sales-orders/$id/dispatch "$(jq -cn --argjson l "$ln" --argjson q "$2" '{lines:[{lineId:$l,quantity:$q}]}')")" >/dev/null
  echo "$id"; }
bill() { # CLIENTE -> número de la factura (corrida → revisada → aprobada: solo las facturas emitidas se concilian; los borradores no)
  local run rid
  run=$(expect 200 "$(req POST /api/v1/billing/runs "$(jq -cn --arg c "$1" --arg a "$(dago 2)" --arg b "$(TZ=America/Puerto_Rico date -d "$HOY +2 day" +%F)" '{clientPublicId:$c,periodStart:$a,periodEnd:$b,includeProducts:true,includeFreight:false}')")")
  rid=$(echo "$run" | jq -r .id)
  expect 200 "$(req POST /api/v1/billing/runs/$rid/review '{}')" >/dev/null
  expect 200 "$(req POST /api/v1/billing/runs/$rid/approve '{}')" | jq -r '.invoices[0].number'; }
step "facturas de venta de Teikem (orden → despacho → corrida de facturación)"
mkorder "$A" 10 >/dev/null; INVA=$(bill "$A")
mkorder "$C" 4 >/dev/null; INVC=$(bill "$C")
[[ -n "$INVA" && "$INVA" != "null" && -n "$INVC" && "$INVC" != "null" ]] || fail "no se generaron las facturas ($INVA, $INVC)"
ok "factura de Alfa $INVA y de Gama $INVC"

# ---------------------------------------------------------------- el reporte sintético
UN="CLIENTE INVENTADO SIN TEIKEM $SFX"
CSV="$TMPD/Open Invoices $SFX.csv"
UA=$(echo "$NA" | tr '[:lower:]' '[:upper:]'); UB=$(echo "$NB" | tr '[:lower:]' '[:upper:]')
{
  printf ',"Type","Date","Num","P. O. #","Name","Terms","Due Date","Class","Aging","Open Balance"\r\n'
  printf '"%s",,,,,,,,,,\r\n' "$UA"
  printf ',"Invoice","%s","%s",,"%s","Net 30","%s",,,60.00\r\n' "$(mdy 0)" "$INVA" "$UA" "$(TZ=America/Puerto_Rico date -d "$HOY +30 day" +%m/%d/%Y)"
  printf ',"Invoice","%s","2025-9%s1","PO-77","%s","Net 30","%s",,"90",300.00\r\n' "$(mdy 120)" "${SFX:0:3}" "$UA" "$(mdy 90)"
  printf '"Total %s",,,,,,,,,,360.00\r\n' "$UA"
  printf '"%s",,,,,,,,,,\r\n' "$UB"
  printf ',"Invoice","%s","2025-9%s2",,"%s","CHEQUE","%s",,"60",150.00\r\n' "$(mdy 60)" "${SFX:0:3}" "$UB" "$(mdy 60)"
  printf ',"Credit Memo","%s","2025-9%s3",,"%s",,"%s",,,-20.00\r\n' "$(mdy 10)" "${SFX:0:3}" "$UB" "$(mdy 10)"
  printf '"Total %s",,,,,,,,,,130.00\r\n' "$UB"
  printf '"%s",,,,,,,,,,\r\n' "$UN"
  printf ',"Invoice","%s","2025-9%s4",,"%s","Net 45","%s",,"55",75.50\r\n' "$(mdy 100)" "${SFX:0:3}" "$UN" "$(mdy 55)"
  printf '"Total %s",,,,,,,,,,75.50\r\n' "$UN"
  printf '"TOTAL",,,,,,,,,,565.50\r\n'
} | iconv -f UTF-8 -t WINDOWS-1252 > "$CSV"
BAD="$TMPD/no-es-el-reporte.csv"; printf 'Nombre,Monto\r\nAlgo,10\r\n' > "$BAD"
EMPTY="$TMPD/vacio.csv"; printf ',"Type","Date","Num","P. O. #","Name","Terms","Due Date","Class","Aging","Open Balance"\r\n"TOTAL",,,,,,,,,,0.00\r\n' > "$EMPTY"
ok "CSV sintético con 3 grupos (conciliada $INVA, externas 2025-9xxx, nota de crédito y un nombre sin cliente)"

step "archivo inválido: 400 con el mensaje exacto"
msg "$(expect 400 "$(import "$BAD")")" "El archivo no es el reporte «Facturas abiertas» de QuickBooks: falta el encabezado Type, Date, Num, Name, Due Date y Open Balance."
msg "$(expect 400 "$(import "$EMPTY")")" "El reporte no trae ninguna factura ni crédito abierto."
msg "$(expect 400 "$(import "$CSV" "cutoffDate=$(TZ=America/Puerto_Rico date -d "$HOY +3 day" +%F)")")" "La fecha de corte no puede ser futura."
R=$(curl -sS -X POST "$BASE/api/v1/receivables/import" -H 'Accept: application/json' -H 'X-Lang: es' -H "Authorization: Bearer $TOKEN" -F "dryRun=true" -w '\n%{http_code}')
msg "$(expect 400 "$R")" "Suba el reporte «Facturas abiertas» (Open Invoices) de QuickBooks en CSV."
ok "sin el encabezado, sin filas, fecha futura y sin archivo: 400"

step "simulación: no escribe nada"
BEFORE=$(expect 200 "$(req GET /api/v1/receivables/batches)" | jq 'length')
SIM=$(expect 200 "$(import "$CSV")")
check "$SIM" "simulación" --arg n "$INVA" '.dryRun==true and (.batchPublicId==null) and .counts.matched==1 and .counts.external>=2 and .counts.unmatched==1 and .counts.credits==1 and ([.matched[]|select(.docNumber==$n and .partial==true)]|length)==1 and (.unmatched|length)==1'
check "$SIM" "totales y fecha de corte de la simulación" '.reportTotal==565.5 and .rowsTotal==565.5 and .cutoffDate=="'"$HOY"'"'
[[ "$(expect 200 "$(req GET /api/v1/receivables/batches)" | jq 'length')" == "$BEFORE" ]] || fail "la simulación no debía crear un lote"
ok "1 conciliada (abono parcial), externas, 1 sin emparejar, 1 crédito; TOTAL cuadra; ningún lote nuevo"

step "confirmar"
CONF=$(expect 200 "$(import "$CSV" "dryRun=false")")
check "$CONF" "confirmación" '.dryRun==false and .batchPublicId!=null and .action=="NEW"'
BATCH=$(echo "$CONF" | jq -r .batchPublicId)
BS=$(expect 200 "$(req GET /api/v1/receivables/batches)")
check "$BS" "el lote confirmado es el vigente" --arg b "$BATCH" '[.[]|select(.publicId==$b and .isCurrent==true)]|length==1'
AGAIN=$(expect 200 "$(import "$CSV" "dryRun=false")")
check "$AGAIN" "el mismo archivo reemplaza su lote" --arg b "$BATCH" '.action=="REPLACE_SAME_FILE" and .replacesBatchPublicId==$b'
BATCH=$(echo "$AGAIN" | jq -r .batchPublicId)
ok "lote $BATCH vigente; el mismo archivo otra vez reemplaza su propio lote"

step "informe de morosidad por cliente y por ruta"
RC=$(expect 200 "$(req GET "$SA/receivables?groupBy=CLIENT&clientPublicId=$A")")
check "$RC" "informe del cliente Alfa" '.snapshot.hasData==true and .snapshot.stale==false and (.clients|length)==1 and .clients[0].overdue==300 and .clients[0].openTotal==360 and .clients[0].oldestOverdueDays==90 and .clients[0].aging.days61To90==300'
RR=$(expect 200 "$(req GET "$SA/receivables?groupBy=ROUTE&routeId=$ROUTE")")
check "$RR" "informe por ruta" --arg r "$ROUTE" '.groupBy=="ROUTE" and (.groups|length)==1 and .groups[0].key==$r and .groups[0].clientCount==2 and .groups[0].overdue==450 and .groups[0].credits==20'
RO=$(expect 200 "$(req GET "$SA/receivables?groupBy=CLIENT&onlyOverdue=true&minOverdue=200&routeId=$ROUTE")")
check "$RO" "solo vencido con mínimo 200" --arg a "$A" '(.clients|length)==1 and .clients[0].clientPublicId==$a'
msg "$(expect 400 "$(req GET "$SA/receivables?groupBy=CITY")")" "Agrupe por CLIENT, ROUTE, CHAIN o REP."
msg "$(expect 400 "$(req GET "$SA/receivables?minOverdue=-1")")" "El vencido mínimo no puede ser negativo."
ok "Alfa: abierto 360, vencido 300 (90 días, franja 61–90); ruta: 2 clientes, vencido 450, créditos 20; filtros y 400"

step "detalle y resumen del cliente"
DA=$(expect 200 "$(req GET "$SA/receivables/clients/$A")")
check "$DA" "detalle de Alfa" --arg n "$INVA" '([.invoices[]|select(.docNumber==$n and .origin=="MATCHED")]|length)==1 and ([.invoices[]|select(.origin=="EXTERNAL" and .daysOverdue==90)]|length)==1'
SUM=$(expect 200 "$(req GET "/api/v1/clients/$A/receivable")")
check "$SUM" "resumen de Alfa" '.snapshot.hasData==true and .overdue==300 and .guard.companyMode!=null and .guard.overdueCounted==300 and .guard.canOverride==true'
PEND=$(expect 200 "$(req GET "$SA/receivables/pending")")
check "$PEND" "el nombre sin emparejar está en pendientes" --arg u "$UN" '([.unmatched[]|select(.nameRaw==$u)]|length)==1'
ok "detalle (conciliada y externa), resumen (vencido que cuenta 300) y pendientes"

step "enlazar a mano el nombre sin emparejar"
msg "$(expect 400 "$(req POST /api/v1/receivables/link "{\"name\":\"\",\"clientId\":$CID}")")" "Indique el nombre de QuickBooks que se enlaza."
msg "$(expect 400 "$(req POST /api/v1/receivables/link "{\"name\":\"$UN\"}")")" "Escoja el cliente de Teikem al que se enlaza el nombre."
LK=$(expect 200 "$(req POST /api/v1/receivables/link "{\"name\":\"$UN\",\"clientId\":$CID}")")
check "$LK" "enlace" --arg c "$C" '.itemsRelinked==1 and .clientPublicId==$c'
check "$(expect 200 "$(req GET "$SA/receivables/pending")")" "el nombre ya no está sin emparejar" --arg u "$UN" '([.unmatched[]|select(.nameRaw==$u)]|length)==0'
check "$(expect 200 "$(req GET "/api/v1/clients/$C/receivable")")" "Gama toma el saldo enlazado" '.openTotal==75.5'
ok "400 sin nombre y sin cliente; enlazado a Gama (1 partida)"

step "ajustes de la compañía: validación y los deja como estaban"
ORIG=$(expect 200 "$(req GET /api/v1/tenant/settings)" | jq -c '{overdueGuardMode,overdueGraceDays,overdueGraceDaysImmediate,overdueMinAmount,overdueMaxStaleDays}')
msg "$(expect 400 "$(req PUT /api/v1/tenant/settings '{"overdueGuardMode":"SOMETIMES"}')")" "El bloqueo por vencido de la compañía debe ser OFF, WARN o BLOCK."
msg "$(expect 400 "$(req PUT /api/v1/tenant/settings '{"overdueGraceDays":400}')")" "Los días de gracia van de 0 a 365."
msg "$(expect 400 "$(req PUT /api/v1/tenant/settings '{"overdueMaxStaleDays":0}')")" "La edad máxima del reporte va de 1 a 365 días."
msg "$(expect 400 "$(req PUT /api/v1/tenant/settings '{"overdueMinAmount":-5}')")" "El monto vencido mínimo va de 0 a 1,000,000 con dos decimales."
SET=$(expect 200 "$(req PUT /api/v1/tenant/settings '{"overdueGraceDays":6,"overdueGraceDaysImmediate":31,"overdueMinAmount":30,"overdueMaxStaleDays":8}')")
check "$SET" "ajustes guardados" '.overdueGraceDays==6 and .overdueGraceDaysImmediate==31 and .overdueMinAmount==30 and .overdueMaxStaleDays==8'
expect 200 "$(req PUT /api/v1/tenant/settings "$ORIG")" | jq -e --argjson o "$ORIG" '.overdueGuardMode==$o.overdueGuardMode and .overdueGraceDays==$o.overdueGraceDays' >/dev/null || fail "no se restablecieron los ajustes"
ok "400 de modo, gracia, edad y monto; guardado y restablecido ($ORIG)"

step "excepción por cliente y bloqueo de la orden de venta"
msg "$(expect 400 "$(req PATCH /api/v1/clients/$A/profile '{"overdueGuard":"MAYBE"}')")" "El bloqueo por vencido del cliente debe ser INHERIT, WARN, BLOCK o NEVER."
expect 200 "$(req PATCH /api/v1/clients/$A/profile '{"overdueGuard":"BLOCK"}')" | jq -e '.overdueGuard=="BLOCK"' >/dev/null || fail "overdueGuard BLOCK de Alfa"
expect 200 "$(req PATCH /api/v1/clients/$B/profile '{"overdueGuard":"WARN"}')" | jq -e '.overdueGuard=="WARN"' >/dev/null || fail "overdueGuard WARN de Beta"
check "$(expect 200 "$(req GET "/api/v1/clients/$A/receivable")")" "resumen de Alfa con BLOCK" '.guard.clientMode=="BLOCK" and .guard.effectiveMode=="BLOCK" and .guard.decision=="BLOCK" and (.guard.message|contains("vencido"))'
OA=$(expect 200 "$(req POST /api/v1/sales-orders "$(jq -cn --arg w "$W" --arg c "$A" --arg p "$P" '{warehousePublicId:$w,clientPublicId:$c,lines:[{productPublicId:$p,quantity:2}]}')")" | jq -r .publicId)
check "$(expect 200 "$(req GET /api/v1/sales-orders/$OA/availability)")" "disponibilidad con BLOCK" '.overdue.decision=="BLOCK" and .overdue.overdue==300 and .overdue.oldestDays==90'
BL=$(expect 422 "$(req POST /api/v1/sales-orders/$OA/request '{}')")
check "$BL" "422 overdue_blocked" '.code=="overdue_blocked" and .errors.overdue[0]=="300.00" and .errors.oldestDays[0]=="90"'
msg "$BL" "El cliente tiene 300.00 vencido (la factura más vieja lleva 90 días)."
ok "Alfa en BLOCK: disponibilidad y 422 overdue_blocked con el mensaje exacto"

step "autorizar el vencido: 403 sin orders.overdue_override, 200 con él"
RN="Vende sin vencido $TS"
expect 200 "$(req POST /api/v1/roles "{\"name\":\"$RN\",\"permissions\":[\"sales.view\",\"sales.create\",\"clients.read\"]}")" >/dev/null
UE="cxc$TS@teikem.local"
expect 200 "$(req POST /api/v1/users "{\"email\":\"$UE\",\"fullName\":\"Vendedor Cobros $TS\",\"password\":\"$PASS\",\"roles\":[\"$RN\"]}")" >/dev/null
T2=$(expect 200 "$(TOKEN= req POST /api/v1/auth/login "{\"email\":\"$UE\",\"password\":\"$PASS\",\"deviceInfo\":\"smoke-cuentas-por-cobrar\"}")" | jq -r .tokens.accessToken)
check "$(expect 200 "$(req GET "/api/v1/clients/$A/receivable" '' "$T2")")" "el vendedor no puede autorizar" '.guard.canOverride==false'
# 2026-12-30: la del administrador es de otra persona para el vendedor (404: no la ve); el permiso del vencido se prueba con una orden suya
msg "$(expect 404 "$(req POST /api/v1/sales-orders/$OA/request '{}' "$T2")")" "Orden de venta no encontrada."
OV=$(expect 200 "$(req POST /api/v1/sales-orders "$(jq -cn --arg w "$W" --arg c "$A" --arg p "$P" '{warehousePublicId:$w,clientPublicId:$c,lines:[{productPublicId:$p,quantity:1}]}')" "$T2")" | jq -r .publicId)
msg "$(expect 403 "$(req POST /api/v1/sales-orders/$OV/request '{"overrideOverdue":true}' "$T2")")" "Falta el permiso 'orders.overdue_override'."
OK=$(expect 200 "$(req POST /api/v1/sales-orders/$OA/request '{"overrideOverdue":true}')")
check "$OK" "solicitada con el vencido autorizado" '.status=="REQUESTED" and .overdue.decision=="BLOCK" and .overdue.overridden==true'
ok "403 para el vendedor sin el permiso; el administrador la solicita con overridden=true"

step "aviso WARN: la orden sigue"
OB=$(expect 200 "$(req POST /api/v1/sales-orders "$(jq -cn --arg w "$W" --arg c "$B" --arg p "$P" '{warehousePublicId:$w,clientPublicId:$c,lines:[{productPublicId:$p,quantity:1}]}')")" | jq -r .publicId)
check "$(expect 200 "$(req GET /api/v1/sales-orders/$OB/availability)")" "disponibilidad con WARN" '.overdue.decision=="WARN"'
check "$(expect 200 "$(req POST /api/v1/sales-orders/$OB/request '{}')")" "solicitada con aviso" '.status=="REQUESTED" and .overdue.decision=="WARN" and .overdue.overridden==false and .overdue.overdue==130'
ok "Beta en WARN: aviso en la disponibilidad y en la respuesta (vencido 130 = 150 − 20 de crédito)"

step "NEVER: sin aviso ni bloqueo"
expect 200 "$(req PATCH /api/v1/clients/$A/profile '{"overdueGuard":"NEVER"}')" >/dev/null
check "$(expect 200 "$(req GET "/api/v1/clients/$A/receivable")")" "Alfa en NEVER" '.guard.decision=="NONE"'
ok "Alfa en NEVER: decisión NONE"

printf '\n\033[1;32mHumo de cuentas por cobrar y morosidad (Lote 257): todo en orden\033[0m\n'
