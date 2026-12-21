#!/usr/bin/env bash
# Pedidos feitos no painel do vendedor (roda a cada 5 minutos): trocar o domínio, reiniciar ou reinstalar o sistema.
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
ACAO=$(echo "$CMD" | sed -n 's/.*"action": *"\([a-z]*\)".*/\1/p')
if [ -n "$ACAO" ]; then
  ID=$(echo "$CMD" | sed -n 's/.*"id": *"\([A-Za-z0-9-]*\)".*/\1/p')
  DOM=$(grep '^DOMAIN=' .env | cut -d= -f2- || true)
  acao_resultado() {  # $1 true/false, $2 detail
    local d; d=$(printf '%s' "$2" | sed 's/\x1b\[[0-9;]*[A-Za-z]//g' | tr -d '\r' | tr -cd '[:print:]\n' | sed 's/\\/\\\\/g; s/"/\\"/g' | awk '{printf "%s\\n", $0}' | tail -c 3500)
    api -X POST -d "{\"action\":\"$ACAO\",\"id\":\"$ID\",\"ok\":$1,\"detail\":\"$d\"}" "$UPDATE_URL/api/releases/command-result" >/dev/null || true
  }
  no_ar() { for _ in $(seq 1 30); do curl -fsS --max-time 10 "https://$DOM/api/branding" >/dev/null 2>&1 && return 0; sleep 10; done; return 1; }
  case "$ACAO" in
    restart)
      log "Reiniciando o sistema (pedido do painel)"
      SAIDA=$(docker compose restart 2>&1) || { acao_resultado false "$SAIDA"; exit 0; }
      if no_ar; then acao_resultado true "Sistema reiniciado e no ar em https://$DOM"
      else acao_resultado false "Reiniciado, mas https://$DOM não respondeu em 5 minutos. Últimas linhas:
$(docker compose logs --tail 20 backend 2>&1)"; fi ;;
    update)
      log "Atualizando agora (pedido do painel)"
      if bash ./auto-atualizar.sh </dev/null >/tmp/pz-atualizar.log 2>&1; then acao_resultado true "$(tail -n 3 /tmp/pz-atualizar.log)"
      else acao_resultado false "$(tail -n 25 /tmp/pz-atualizar.log)"; fi ;;
    reinstall)
      log "Reinstalando (pedido do painel)"
      if bash ./instalar.sh </dev/null >/tmp/pz-reinstalar.log 2>&1; then acao_resultado true "Instalação refeita: https://$DOM"
      else acao_resultado false "$(tail -n 25 /tmp/pz-reinstalar.log)"; fi ;;
  esac
  exit 0
fi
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
