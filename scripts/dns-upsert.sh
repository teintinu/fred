#!/usr/bin/env bash
#
# Publica os registros A de fred.teintinu.com na zona teintinu.com.
#
# REGRAS
#   a) Script manual. Não roda por deploy, merge ou scheduler.
#   b) Faz backup do arquivo de zona antes de editar.
#   c) É idempotente: não duplica registro e não incrementa serial sem mudança.
#   d) Depois de recarregar o primário, aguarda a transferência para o secundário.
#
# Uso:
#   ./scripts/dns-upsert.sh
#   ./scripts/dns-upsert.sh --check   # apenas verifica, não altera
#
set -euo pipefail

HOST="${HOST:-fred.teintinu.com}"
PRIMARY_IP="${PRIMARY_IP:-187.41.110.244}"
SECONDARY_IP="${SECONDARY_IP:-187.124.248.88}"
ZONE_FILE="${ZONE_FILE:-/var/lib/bind/db.teintinu.com}"
ZONE_NAME="${ZONE_NAME:-teintinu.com}"

log() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
fail() { printf '\033[1;31m[erro] %s\033[0m\n' "$*" >&2; exit 1; }

check_only=false
[ "${1:-}" = "--check" ] && check_only=true

require() { command -v "$1" >/dev/null 2>&1 || fail "Comando obrigatório não encontrado: $1"; }
require ssh
require dig

log "Estado atual nos dois nameservers"
echo "primário $PRIMARY_IP:"
dig +short "@$PRIMARY_IP" "$HOST" A || true
echo "secundário $SECONDARY_IP:"
dig +short "@$SECONDARY_IP" "$HOST" A || true

if [ "$check_only" = true ]; then
  log "Check solicitado: nada será alterado."
  exit 0
fi

log "Atualizando a zona $ZONE_NAME no primário $PRIMARY_IP"
ssh -o BatchMode=yes -o ConnectTimeout=20 -o StrictHostKeyChecking=accept-new "root@$PRIMARY_IP" \
  "HOST='$HOST' PRIMARY_IP='$PRIMARY_IP' SECONDARY_IP='$SECONDARY_IP' ZONE_FILE='$ZONE_FILE' ZONE_NAME='$ZONE_NAME' bash -s" <<'REMOTE'
set -euo pipefail

[ -f "$ZONE_FILE" ] || { echo "Arquivo de zona ausente: $ZONE_FILE" >&2; exit 1; }

wanted_a="$(dig +short @127.0.0.1 "$HOST" A 2>/dev/null | sort -u || true)"
current_has() { grep -Eq "^${HOST%%.*}[[:space:]]+IN[[:space:]]+A[[:space:]]+$1([[:space:]]|$)" "$ZONE_FILE"; }

missing=()
for ip in "$PRIMARY_IP" "$SECONDARY_IP"; do
  if ! current_has "$ip"; then missing+=("$ip"); fi
done

if [ "${#missing[@]}" -eq 0 ]; then
  echo "Registros A já presentes; nenhuma alteração de zona."
  exit 0
fi

backup="${ZONE_FILE}.bak-fred-$(date -u +%Y%m%d%H%M%S)"
cp "$ZONE_FILE" "$backup"
echo "Backup: $backup"

for ip in "${missing[@]}"; do
  printf '%s IN A %s\n' "${HOST%%.*}" "$ip" >> "$ZONE_FILE"
  echo "Adicionado: ${HOST%%.*} IN A $ip"
done

serial="$(awk '/[[:space:]]SOA[[:space:]]/ {print $6; exit}' "$ZONE_FILE")"
[ -n "$serial" ] || { echo "Serial não encontrado na zona." >&2; exit 1; }
new_serial="$(date -u +%Y%m%d)01"
if [ "$new_serial" -le "$serial" ]; then new_serial=$((serial + 1)); fi
sed -i "0,/${serial}/s/${serial}/${new_serial}/" "$ZONE_FILE"
echo "Serial: $serial -> $new_serial"

if command -v named-checkzone >/dev/null 2>&1; then
  named-checkzone "$ZONE_NAME" "$ZONE_FILE" >/dev/null
  echo "Zona validada por named-checkzone."
fi

rndc reload "$ZONE_NAME" >/dev/null
echo "Primário recarregado."
REMOTE

log "Aguardando a transferência para o secundário"
for attempt in $(seq 1 24); do
  primary_answer="$(dig +short "@$PRIMARY_IP" "$HOST" A | sort -u | tr '\n' ' ')"
  secondary_answer="$(dig +short "@$SECONDARY_IP" "$HOST" A | sort -u | tr '\n' ' ')"
  if [ -n "$primary_answer" ] && [ "$primary_answer" = "$secondary_answer" ]; then
    log "DNS propagado nos dois nameservers: $primary_answer"
    exit 0
  fi
  sleep 5
done

fail "O secundário não confirmou os registros a tempo. Confira /var/lib/bind no primário e o log do BIND."
