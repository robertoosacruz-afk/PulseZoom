#!/usr/bin/env bash
# Pedidos feitos no painel do vendedor (roda a cada 5 minutos): hoje, trocar o domínio do sistema.
set -euo pipefail
cd "$(dirname "$0")"
[ -f atualizacao.conf ] && [ -f .env ] || exit 0
source ./atualizacao.conf
[ -n "${UPDATE_TOKEN:-}" ] || exit 0
log() { echo "[$(date '+%F %T')] $*"; }
api() { curl -fsS --max-time 30 -H "Authorization: Bearer $UPDATE_TOKEN" -H "Content-Type: application/json" "$@"; }
resultado() {  # $1 domain, $2 true/false, $3 detail (plain text)
  local d; d=$(printf '%s' "$3" | tr -cd '[:print:]\n' | sed 's/\\/\\\\/g; s/"/\\"/g' | awk '{printf "%s\\n", $0}' | tail -c 3500)
  api -X POST -d "{\"domain\":\"$1\",\"ok\":$2,\"detail\":\"$d\"}" "$UPDATE_URL/api/releases/command-result" >/dev/null || true
}

CMD=$(api "$UPDATE_URL/api/releases/command" 2>/dev/null) || exit 0
NOVO=$(echo "$CMD" | sed -n 's/.*"domain": *"\([^"]*\)".*/\1/p' | tr 'A-Z' 'a-z' | tr -cd 'a-z0-9.-')
[ -n "$NOVO" ] || exit 0
[[ "$NOVO" =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]] || { resultado "$NOVO" false "Domínio inválido"; exit 0; }
ATUAL=$(grep '^DOMAIN=' .env | cut -d= -f2- || true)
if [ "$ATUAL" = "$NOVO" ] && curl -fsS --max-time 10 "https://$NOVO/api/branding" >/dev/null 2>&1; then
  resultado "$NOVO" true "O sistema já estava neste domínio."; exit 0
fi

log "Trocando o domínio: $ATUAL -> $NOVO"
IP_SERVIDOR=$(curl -fsS --max-time 10 https://api.ipify.org || true)
IP_DOMINIO=$(getent ahostsv4 "$NOVO" | awk 'NR==1{print $1}' || true)
if [ -n "$IP_SERVIDOR" ] && [ "$IP_DOMINIO" != "$IP_SERVIDOR" ]; then
  resultado "$NOVO" false "O domínio $NOVO aponta para '${IP_DOMINIO:-nada}', mas este servidor é $IP_SERVIDOR. Ajuste o registro A no DNS e peça a troca de novo."
  exit 0
fi
sed -i "s#^DOMAIN=.*#DOMAIN=$NOVO#" .env
SAIDA=$(docker compose up -d --force-recreate web backend 2>&1) || { resultado "$NOVO" false "$SAIDA"; exit 0; }
for _ in $(seq 1 18); do  # up to 3 minutes for the HTTPS certificate
  if curl -fsS --max-time 10 "https://$NOVO/api/branding" >/dev/null 2>&1; then
    log "Domínio trocado para $NOVO"; resultado "$NOVO" true "Site no ar em https://$NOVO"; exit 0
  fi
  sleep 10
done
resultado "$NOVO" false "O domínio foi trocado, mas https://$NOVO ainda não respondeu (o cadeado pode demorar). Últimas linhas:
$(docker compose logs --tail 15 web 2>&1)"
