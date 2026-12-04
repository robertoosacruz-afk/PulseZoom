#!/usr/bin/env bash
# Confere se a VPS atende aos requisitos e envia o resultado para o painel do vendedor.
#   curl -fsSL https://SEU-DOMINIO/api/releases/verificar | sudo bash -s CODIGO
CODIGO="${1:-${CODIGO:-}}"
ORIGEM="${ORIGEM_OVERRIDE:-__ORIGEM__}"
FONTE="${FONTE:-verificar}"
[ -n "$CODIGO" ] || { echo "Faltou o código. Use: curl -fsSL $ORIGEM/api/releases/verificar | sudo bash -s SEU-CODIGO"; exit 1; }
command -v curl >/dev/null || { apt-get update -qq && apt-get install -y -qq curl >/dev/null; }
limpa() { echo "$1" | tr -d '"\\' | tr '\n' ' ' | sed 's/ *$//'; }

. /etc/os-release 2>/dev/null || true
MEM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
DISK_GB=$(df -BG --output=avail / | tail -1 | tr -dc '0-9')
CPUS=$(nproc 2>/dev/null || echo 1)
AVX=false; grep -qw avx /proc/cpuinfo && AVX=true
NET=false
if curl -sS --max-time 15 -o /dev/null https://registry-1.docker.io/v2/ 2>/dev/null || curl -fsS --max-time 15 -o /dev/null https://www.google.com 2>/dev/null; then NET=true; fi
PORTAS=$(ss -ltnpH '( sport = :80 or sport = :443 )' 2>/dev/null | grep -v docker-proxy | grep -o 'users:(("[^"]*' | cut -d'"' -f2 | sort -u | tr '\n' ' ')
DOCKER=false; command -v docker >/dev/null && DOCKER=true
PAINEL=""
for p in "/usr/local/cpanel:cPanel" "/usr/local/psa:Plesk" "/usr/local/CyberCP:CyberPanel" "/www/server/panel:aaPanel" "/usr/local/hestia:HestiaCP" "/home/clp:CloudPanel" "/usr/local/vesta:VestaCP"; do
  [ -e "${p%%:*}" ] && PAINEL="$PAINEL ${p##*:}"
done
IP=$(curl -fsS --max-time 10 https://api.ipify.org 2>/dev/null || true)

JSON=$(printf '{"os_id":"%s","os_version":"%s","os_name":"%s","arch":"%s","mem_mb":%s,"disk_gb":%s,"cpus":%s,"avx":%s,"internet":%s,"ports_busy":"%s","docker":%s,"panel":"%s","ip":"%s","source":"%s"}' \
  "$(limpa "${ID:-}")" "$(limpa "${VERSION_ID:-}")" "$(limpa "${PRETTY_NAME:-}")" "$(uname -m)" "${MEM_MB:-0}" "${DISK_GB:-0}" "${CPUS:-1}" \
  "$AVX" "$NET" "$(limpa "$PORTAS")" "$DOCKER" "$(limpa "$PAINEL")" "$(limpa "$IP")" "$FONTE")

RESULTADO=$(curl -sS --max-time 30 -X POST -H "Authorization: Bearer $CODIGO" -H 'Content-Type: application/json' \
  -d "$JSON" "$ORIGEM/api/releases/precheck?text=1" 2>/dev/null) || RESULTADO=""
if [ -z "$RESULTADO" ]; then
  echo "Não foi possível enviar o resultado ao painel (sem conexão com $ORIGEM)."
else
  echo "$RESULTADO"
fi
echo "$RESULTADO" | grep -q "^REPROVADO" && exit 2
exit 0
