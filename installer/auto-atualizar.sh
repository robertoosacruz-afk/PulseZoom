#!/usr/bin/env bash
# Atualização automática (roda todo dia às 4h pelo agendador do sistema). Pode rodar na mão: sudo bash auto-atualizar.sh
set -euo pipefail
cd "$(dirname "$0")"
DIR="$(pwd)"
source ./atualizacao.conf
LOCAL=$(cat VERSION 2>/dev/null || echo "nenhuma")
log() { echo "[$(date '+%F %T')] $*"; }

[ -n "${UPDATE_TOKEN:-}" ] || { log "Sem código de instalação em atualizacao.conf; atualização automática desligada."; exit 0; }
INFO=$(curl -fsS --max-time 60 -H "Authorization: Bearer $UPDATE_TOKEN" "$UPDATE_URL/api/releases/latest") || { log "Servidor de atualizações indisponível, tento amanhã."; exit 0; }
REMOTA=$(echo "$INFO" | python3 -c "import sys,json;print(json.load(sys.stdin)['version'])")
HASH=$(echo "$INFO" | python3 -c "import sys,json;print(json.load(sys.stdin)['sha256'])")
PUB="$DIR/publicar"  # copy of the package this server hands out when it sells installs too ("Sistema completo")
if [ "$REMOTA" = "$LOCAL" ] && grep -qs "\"$REMOTA\"" "$PUB/version.json"; then log "Já está na versão mais nova ($LOCAL)."; exit 0; fi

log "Nova versão: $LOCAL -> $REMOTA. Baixando..."
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
curl -fsS --max-time 900 -H "Authorization: Bearer $UPDATE_TOKEN" -o "$TMP/pacote.zip" "$UPDATE_URL/api/releases/download"
echo "$HASH  $TMP/pacote.zip" | sha256sum -c --quiet || { log "Arquivo baixado corrompido, cancelado."; exit 1; }
mkdir -p "$PUB" && cp "$TMP/pacote.zip" "$PUB/pulsezoom-instalador.zip"
unzip -oqj "$TMP/pacote.zip" pulsezoom/bootstrap.sh pulsezoom/verificar.sh -d "$PUB" 2>/dev/null || true
printf '{"version": "%s", "sha256": "%s"}\n' "$REMOTA" "$HASH" > "$PUB/version.json"
if [ "$REMOTA" = "$LOCAL" ] || [ -n "${PZ_SO_PUBLICAR:-}" ]; then log "Pacote para revenda publicado ($REMOTA)."; exit 0; fi
command -v unzip >/dev/null || apt-get install -y -qq unzip >/dev/null
command -v rsync >/dev/null || apt-get install -y -qq rsync >/dev/null
unzip -q "$TMP/pacote.zip" -d "$TMP"

# Os dados (banco, arquivos, WhatsApp) ficam nos volumes do Docker; aqui só troca o programa.
rsync -a --delete --exclude '.env' --exclude 'copias/' --exclude 'publicar/' --exclude 'atualizacao.conf' --exclude 'backend/atualizacao.conf' "$TMP/pulsezoom/" "$DIR/"
chmod +x "$DIR"/*.sh
bash "$DIR/atualizar.sh"
log "Atualizado para a versão $REMOTA."
