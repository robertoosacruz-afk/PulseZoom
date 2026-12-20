#!/usr/bin/env bash
# Instalador do sistema de multiatendimento WhatsApp (Ubuntu/Debian).
# Interativo:      sudo bash instalar.sh
# Sem perguntas:   sudo DOMAIN=... ADMIN_EMAIL=... ADMIN_PASSWORD=... bash instalar.sh
set -Eeuo pipefail
cd "$(dirname "$0")"
DIR="$(pwd)"
LOG=/var/log/pulsezoom-instalacao.log
ETAPA="início"

VERDE='\033[1;32m'; AMARELO='\033[1;33m'; VERMELHO='\033[1;31m'; NC='\033[0m'
CODIGO=$(grep '^UPDATE_TOKEN=' atualizacao.conf 2>/dev/null | cut -d= -f2- || true)
ORIGEM=$(grep '^UPDATE_URL=' atualizacao.conf 2>/dev/null | cut -d= -f2- || true)
# Tells the seller's panel how the installation is going (never stops the installer).
# last lines of the log, JSON-safe, so the seller sees the real error in the panel
cauda() { [ -f "${LOG:-}" ] && tail -n 30 "$LOG" | sed 's/\x1b\[[0-9;]*[A-Za-z]//g' | tr -d '\r' | tr '\t' ' ' | tr -cd '[:print:]\n' | sed 's/\\/\\\\/g; s/"/\\"/g' | awk '{printf "%s\\n", $0}' | tail -c 3500; }
relatar() {
  [ -n "$CODIGO" ] && [ -n "$ORIGEM" ] && command -v curl >/dev/null || return 0
  local d; d=$(printf '{"stage":"%s","status":"%s","domain":"%s","detail":"%s"}' "$(echo "$1" | tr -d '"\\')" "$2" "${DOMAIN:-}" "${3:-}")
  curl -fsS --max-time 8 -X POST -H "Authorization: Bearer $CODIGO" -H 'Content-Type: application/json' -d "$d" "$ORIGEM/api/releases/report" >/dev/null 2>&1 || true
}
ok()    { echo -e "${VERDE}✔ $*${NC}"; }
info()  { ETAPA="$*"; echo -e "\n${AMARELO}➜ $*${NC}"; relatar "$*" running; }
aviso() { echo -e "${AMARELO}! $*${NC}"; }
erro()  { echo -e "\n${VERMELHO}✖ $*${NC}"; relatar "$ETAPA: $*" failed "$(cauda)"; exit 1; }
# Finds the terminal the person is typing in. Some web consoles (e.g. Hostinger's) have a /dev/tty that cannot be used:
# questions written there never show up and the install sits forever at "Configurando". Use the real screen device instead.
achar_tty() {
  local fd p
  [ -n "${PZ_TTY:-}" ] && [ -c "$PZ_TTY" ] && [ -w "$PZ_TTY" ] && { echo "$PZ_TTY"; return 0; }
  for fd in 0 1 2; do
    p=$(readlink -f "/proc/$$/fd/$fd" 2>/dev/null) || continue
    case "$p" in /dev/pts/*|/dev/tty[0-9]*|/dev/ttyS*|/dev/hvc*|/dev/console) [ -r "$p" ] && [ -w "$p" ] && { echo "$p"; return 0; } ;; esac
  done
  tty -s 2>/dev/null </dev/tty && { echo /dev/tty; return 0; }
  return 1
}
TTY=$(achar_tty || true)
# Reads one answer key by key so both Enter codes end it (some web consoles send only "\r"). hide=1 for passwords.
# Gives up after 30 min without typing, so the install never hangs forever.
_ler() {
  local hide=$1 v="" c
  [ -n "$TTY" ] || return 1
  while true; do
    IFS= read -r -s -n1 -t 1800 c < "$TTY" || return 1
    case "$c" in
      ""|$'\r'|$'\n') break ;;
      $'\177'|$'\b') [ -n "$v" ] && { v=${v%?}; printf '\b \b' > "$TTY"; } ;;
      *) v+=$c; [ "$hide" = 1 ] && printf '*' > "$TTY" || printf '%s' "$c" > "$TTY" ;;
    esac
  done
  printf '\n' > "$TTY"
  echo "$v"
}
pergunta() { [ -n "$TTY" ] || return 1; printf '\n\033[1;36m%s\033[0m' "$1" > "$TTY"; _ler 0; }
senha()    { [ -n "$TTY" ] || return 1; printf '\033[1;36m%s\033[0m' "$1" > "$TTY"; _ler 1; }
rnd() { openssl rand -hex "$1" 2>/dev/null || head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'; }
# Asks the hosted panel whether $DOMAIN already points to this VPS; prints plain-language fixes. Sets DOM_STATUS.
testar_dominio() {
  DOM_STATUS=""
  [ -n "$CODIGO" ] && [ -n "$ORIGEM" ] || return 0
  local ip r
  ip=$(curl -fsS --max-time 10 https://api.ipify.org 2>/dev/null || true)
  r=$(curl -fsS --max-time 25 -X POST -H "Authorization: Bearer $CODIGO" -H 'Content-Type: application/json' \
      -d "{\"domain\":\"$DOMAIN\",\"ip\":\"$ip\"}" "$ORIGEM/api/releases/domain-check?text=true" 2>/dev/null) || return 0
  DOM_STATUS=$(printf '%s\n' "$r" | head -n1)
  printf '%s\n' "$r" | tail -n +2
}
conferir_dominio() {
  echo -e "\n${AMARELO}Testando se o domínio $DOMAIN já aponta para este servidor...${NC}"
  while true; do
    testar_dominio
    [ "$DOM_STATUS" = fail ] || return 0
    [ -n "$TTY" ] || { echo "A instalação continua; o cadeado (HTTPS) sai sozinho quando o domínio for corrigido."; return 0; }
    local r; r=$(pergunta "Corrija e aperte Enter para testar de novo, ou digite C e Enter para continuar assim: ") || return 0
    [[ "$r" =~ ^[cC] ]] && { echo "Continuando. O cadeado (HTTPS) sai sozinho quando o domínio for corrigido."; return 0; }
  done
}
sem_terminal() {
  echo -e "\n${VERMELHO}✖ Não consegui ler as respostas neste terminal.${NC}"
  echo "Rode o comando de novo já com as respostas, tudo numa linha (troque pelos seus dados):"
  echo "  curl -fsSL ${ORIGEM:-https://SEU-DOMINIO}/api/releases/instalar | sudo DOMAIN=atendimento.suaempresa.com.br ADMIN_EMAIL=voce@email.com ADMIN_PASSWORD='SuaSenha123' bash -s ${CODIGO:-SEU-CODIGO}"
  relatar "Configurando: terminal sem resposta" failed
  exit 1
}

[ "$(id -u)" -eq 0 ] || erro "Rode como administrador: sudo bash instalar.sh"
# keeps only what a domain can have: pasting with Ctrl+V in some terminals adds an invisible ^V (\x16)
limpar_dominio() { echo "$1" | sed -E 's#^[[:space:]]*https?://##; s#/.*$##' | tr 'A-Z' 'a-z' | tr -cd 'a-z0-9.-' | sed -E 's/^[.-]+//; s/[.-]+$//'; }
dominio_ok() { [[ "$1" =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]]; }
DOMAIN_ARG=$(limpar_dominio "${DOMAIN:-}")
# ---------- 0. Perguntas (antes das etapas demoradas) ----------
if [ ! -f .env ]; then
  [ -n "$TTY" ] && stty sane < "$TTY" 2>/dev/null || true  # Enter must end the answer even if a previous step left the terminal in raw mode
  [ -n "${DOMAIN:-}" ] || { [ -n "$TTY" ] || sem_terminal; echo -e "${AMARELO}Antes de começar, responda as perguntas abaixo (digite e aperte Enter):${NC}" > "$TTY"; }
  DOMAIN=${DOMAIN:-$(pergunta "Domínio do sistema (ex.: atendimento.suaempresa.com.br): " || echo __SEM__)}
  [ "$DOMAIN" != __SEM__ ] || sem_terminal
  DOMAIN=$(limpar_dominio "$DOMAIN")
  dominio_ok "$DOMAIN" || erro "Domínio inválido: '$DOMAIN'. Digite só o endereço, ex.: atendimento.suaempresa.com.br"
  conferir_dominio
  ADMIN_EMAIL=${ADMIN_EMAIL:-$(pergunta "E-mail do administrador: " || echo __SEM__)}
  [ "$ADMIN_EMAIL" != __SEM__ ] || sem_terminal
  ADMIN_EMAIL=$(echo "$ADMIN_EMAIL" | tr -d '[:space:]' | tr 'A-Z' 'a-z')
  [[ "$ADMIN_EMAIL" == *@*.* ]] || erro "E-mail inválido: '$ADMIN_EMAIL'."
  if [ -z "${ADMIN_PASSWORD:-}" ]; then
    while true; do
      P1=$(senha "Senha do administrador (mínimo 8 caracteres): ") || sem_terminal
      P2=$(senha "Repita a senha: ") || sem_terminal
      [ "$P1" = "$P2" ] || { echo "As senhas não conferem, tente de novo." > "$TTY"; continue; }
      [ "${#P1}" -ge 8 ] || { echo "A senha precisa de pelo menos 8 caracteres." > "$TTY"; continue; }
      break
    done
    ADMIN_PASSWORD=$P1
  fi
  [ "${#ADMIN_PASSWORD}" -ge 8 ] || erro "A senha precisa de pelo menos 8 caracteres."
  if grep -qw avx /proc/cpuinfo; then MONGO_IMAGE=mongo:7; else MONGO_IMAGE=mongo:4.4; fi
  {
    echo "DOMAIN=$DOMAIN"
    echo "ADMIN_EMAIL=$ADMIN_EMAIL"
    echo "ADMIN_PASSWORD=${ADMIN_PASSWORD//\$/\$\$}"
    echo "JWT_SECRET=$(rnd 32)"
    echo "WEBHOOK_CRON_SECRET=$(rnd 24)"
    echo "MONGO_IMAGE=$MONGO_IMAGE"
    echo "TZ=America/Sao_Paulo"
  } > .env
  chmod 600 .env
  ok "Configuração salva em $DIR/.env"
fi
[ "${1:-}" = "--perguntas" ] && exit 0  # bootstrap: only the questions, the rest runs in the background

touch "$LOG"; exec > >(tee -a "$LOG") 2>&1
trap 'relatar "$ETAPA" failed "$(cauda)"; echo -e "\n${VERMELHO}✖ A instalação parou na etapa: ${ETAPA}${NC}\nRode de novo: sudo bash $DIR/instalar.sh (é seguro repetir).\nSe repetir o erro, rode: sudo bash $DIR/diagnostico.sh e envie o arquivo gerado ao suporte."' ERR

echo -e "${VERDE}=============================================="
echo "   Instalação do Sistema de Multiatendimento  "
echo -e "==============================================${NC}"
echo "Registro completo em: $LOG"
relatar "Instalação iniciada" running

# ---------- 1. Conferências do servidor ----------
info "Conferindo o servidor"
. /etc/os-release 2>/dev/null || true
case "${ID:-}${ID_LIKE:-}" in *ubuntu*|*debian*) ok "Sistema: ${PRETTY_NAME:-desconhecido}" ;; *) erro "Use Ubuntu 22.04/24.04 ou Debian 12. Este servidor é: ${PRETTY_NAME:-desconhecido}" ;; esac
case "$(uname -m)" in x86_64|aarch64) ok "Processador: $(uname -m)" ;; *) erro "Processador $(uname -m) não suportado (use x86_64 ou ARM64)." ;; esac
LIVRE_GB=$(df -BG --output=avail / | tail -1 | tr -dc '0-9')
[ "${LIVRE_GB:-0}" -ge 8 ] || erro "Pouco espaço em disco: ${LIVRE_GB} GB livres (mínimo 8 GB)."
ok "Disco livre: ${LIVRE_GB} GB"
MEM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
ok "Memória: ${MEM_MB} MB"
curl -fsS --max-time 15 https://registry-1.docker.io/v2/ -o /dev/null 2>/dev/null || curl -fsS --max-time 15 -I https://www.google.com -o /dev/null \
  || erro "O servidor está sem internet (ou bloqueando conexões de saída). Verifique com o provedor."
ok "Internet funcionando"
if [ -n "$CODIGO" ] && [ -f verificar.sh ]; then
  FONTE=instalar ORIGEM_OVERRIDE="$ORIGEM" bash verificar.sh "$CODIGO" | sed -n '3,20p' || true
fi

# ---------- 2. Ferramentas e memória extra ----------
info "Esperando outras instalações do sistema terminarem"
for _ in $(seq 1 120); do
  if ! fuser /var/lib/dpkg/lock-frontend /var/lib/apt/lists/lock >/dev/null 2>&1 && ! pgrep -x unattended-upgr >/dev/null; then break; fi
  sleep 5
done
APT="apt-get -y -qq -o DPkg::Lock::Timeout=600"
export DEBIAN_FRONTEND=noninteractive
info "Instalando ferramentas básicas"
$APT update >/dev/null || $APT update
$APT install curl ca-certificates openssl dnsutils unzip rsync psmisc >/dev/null
ok "Ferramentas instaladas"

if [ "$MEM_MB" -lt 3500 ] && ! swapon --show | grep -q .; then
  info "Criando 4 GB de memória extra (swap)"
  fallocate -l 4G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=4096 status=none
  chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  ok "Swap criado"
fi

# ---------- 3. Docker ----------
info "Instalando o Docker"
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com -o /tmp/get-docker.sh && sh /tmp/get-docker.sh >/dev/null 2>&1 \
    || { aviso "Instalador oficial falhou, tentando pelos pacotes do sistema..."; $APT install docker.io >/dev/null; }
fi
systemctl enable --now docker >/dev/null 2>&1 || service docker start >/dev/null 2>&1 || true
if ! docker compose version >/dev/null 2>&1; then
  $APT install docker-compose-plugin >/dev/null 2>&1 || $APT install docker-compose-v2 >/dev/null 2>&1 || {
    ARCH=$(uname -m); mkdir -p /usr/local/lib/docker/cli-plugins
    curl -fsSL "https://github.com/docker/compose/releases/latest/download/docker-compose-linux-${ARCH}" -o /usr/local/lib/docker/cli-plugins/docker-compose
    chmod +x /usr/local/lib/docker/cli-plugins/docker-compose; }
fi
for _ in $(seq 1 30); do docker info >/dev/null 2>&1 && break; sleep 2; done
docker info >/dev/null 2>&1 || erro "O Docker não iniciou. Reinicie o servidor (reboot) e rode o instalador de novo."
docker compose version >/dev/null 2>&1 || erro "Não foi possível instalar o Docker Compose."
ok "Docker $(docker --version | awk '{print $3}' | tr -d ,) pronto"

# ---------- 4. Configuração ----------
info "Configurando"
[ -f .env ] || erro "Configuração não encontrada. Rode o comando de instalação de novo."
DOMAIN=$(limpar_dominio "$(grep '^DOMAIN=' .env | cut -d= -f2-)")
# a new domain given on the command line (sudo DOMAIN=novo.com.br ...) replaces the saved one
if [ -n "$DOMAIN_ARG" ] && dominio_ok "$DOMAIN_ARG"; then DOMAIN=$DOMAIN_ARG; fi
dominio_ok "$DOMAIN" || erro "Domínio salvo inválido: '$DOMAIN'. Rode de novo com: sudo DOMAIN=seudominio.com.br bash instalar.sh"
sed -i "s#^DOMAIN=.*#DOMAIN=$DOMAIN#" .env
ok "Domínio: $DOMAIN"

IP_SERVIDOR=$(curl -fsS --max-time 10 https://api.ipify.org || true)
IP_DOMINIO=$(dig +short "$DOMAIN" A | grep -E '^[0-9.]+$' | tail -n1 || true)
if [ -n "$IP_SERVIDOR" ] && [ "$IP_SERVIDOR" != "$IP_DOMINIO" ]; then
  aviso "O domínio $DOMAIN aponta para '${IP_DOMINIO:-nada}', mas este servidor é $IP_SERVIDOR."
  aviso "O sistema vai subir, mas o cadeado (HTTPS) só funciona quando o domínio apontar para $IP_SERVIDOR."
  aviso "Se usa Cloudflare, deixe a nuvem cinza (Somente DNS)."
fi

# ---------- 5. Portas 80 e 443 ----------
info "Liberando as portas 80 e 443"
for svc in apache2 nginx httpd caddy lighttpd; do
  if systemctl is-active --quiet "$svc" 2>/dev/null; then
    aviso "Desligando o $svc, que estava ocupando a porta do site."
    systemctl disable --now "$svc" >/dev/null 2>&1 || true
  fi
done
if ss -ltnpH '( sport = :80 or sport = :443 )' | grep -v docker-proxy | grep -q . && ! docker compose ps -q web 2>/dev/null | grep -q .; then
  ss -ltnp '( sport = :80 or sport = :443 )' || true
  erro "Outro programa está usando a porta 80 ou 443 (veja acima). Desligue-o e rode o instalador de novo."
fi
if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; ok "Firewall liberado"
fi
ok "Portas livres"

# ---------- 6. Atualização automática ----------
info "Ativando a atualização automática (todo dia às 4h)"
chmod +x "$DIR"/*.sh
cat > /etc/systemd/system/pulsezoom-atualizacao.service <<UNIT
[Unit]
Description=Atualizacao automatica do sistema de multiatendimento
After=docker.service network-online.target

[Service]
Type=oneshot
WorkingDirectory=$DIR
ExecStart=/bin/bash $DIR/auto-atualizar.sh
StandardOutput=append:/var/log/pulsezoom-atualizacao.log
StandardError=append:/var/log/pulsezoom-atualizacao.log
UNIT
cat > /etc/systemd/system/pulsezoom-atualizacao.timer <<UNIT
[Unit]
Description=Confere atualizacoes todo dia de madrugada

[Timer]
OnCalendar=*-*-* 04:00:00 America/Sao_Paulo
RandomizedDelaySec=30min
Persistent=true

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now pulsezoom-atualizacao.timer >/dev/null 2>&1 || aviso "Não consegui ativar a atualização automática (o sistema funciona normalmente)."
ok "Atualização automática ativada"
# Pedidos do painel (trocar domínio): confere a cada 5 minutos
cat > /etc/systemd/system/pulsezoom-comandos.service <<UNIT
[Unit]
Description=Pedidos do painel do sistema de multiatendimento
After=docker.service network-online.target

[Service]
Type=oneshot
WorkingDirectory=$DIR
ExecStart=/bin/bash $DIR/comandos.sh
StandardOutput=append:/var/log/pulsezoom-comandos.log
StandardError=append:/var/log/pulsezoom-comandos.log
UNIT
cat > /etc/systemd/system/pulsezoom-comandos.timer <<UNIT
[Unit]
Description=Confere pedidos do painel a cada 5 minutos

[Timer]
OnBootSec=2min
OnUnitActiveSec=5min

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now pulsezoom-comandos.timer >/dev/null 2>&1 || true

# copy of the package, used only if this server is switched to "Sistema completo" and sells installs too
mkdir -p "$DIR/publicar"
[ -f "$DIR/publicar/version.json" ] || PZ_SO_PUBLICAR=1 bash "$DIR/auto-atualizar.sh" >/dev/null 2>&1 || true

# ---------- 7. Subir o sistema ----------
tentar() { local n=1; until "$@"; do [ $n -ge 3 ] && return 1; aviso "Falhou, tentando de novo em $((n*30))s ($n/3)..."; sleep $((n*30)); n=$((n+1)); done; }
info "Baixando os componentes (banco de dados e servidor web)"
tentar docker compose pull --quiet mongo web agendador
info "Preparando o servidor do sistema (de 3 a 8 minutos)"
LIVRE_GB=$(df -BG --output=avail / | tail -1 | tr -dc '0-9')
[ "${LIVRE_GB:-0}" -ge 3 ] || { docker builder prune -af >/dev/null 2>&1 || true; LIVRE_GB=$(df -BG --output=avail / | tail -1 | tr -dc '0-9'); }
[ "${LIVRE_GB:-0}" -ge 3 ] || erro "Disco cheio: só ${LIVRE_GB} GB livres. Libere espaço ou aumente o disco da VPS."
tentar docker pull -q python:3.11-slim-bookworm >/dev/null \
  || aviso "Não consegui baixar a imagem base do Docker Hub (limite de downloads ou rede). Tentando com o que já existe..."
# --progress=plain shows the real error (pip, rede, disco) in the log and in the panel
build_backend() { docker compose build --progress=plain backend; }
if ! tentar build_backend; then
  docker builder prune -af >/dev/null 2>&1 || true
  DOCKER_BUILDKIT=0 docker compose build backend || erro "Não foi possível preparar o servidor (veja as últimas linhas acima: rede, disco ou Docker Hub)."
fi
info "Ligando o sistema"
docker compose up -d --remove-orphans

info "Aguardando o sistema responder"
for _ in $(seq 1 60); do
  docker compose exec -T backend curl -fsS http://localhost:8001/api/branding >/dev/null 2>&1 && break
  sleep 5
done
docker compose exec -T backend curl -fsS http://localhost:8001/api/branding >/dev/null 2>&1 \
  || { docker compose logs --tail 40 backend; erro "O sistema não iniciou (veja as mensagens acima)."; }
ok "Sistema ligado"

for _ in $(seq 1 24); do
  if curl -fsS --max-time 10 "https://$DOMAIN/api/branding" >/dev/null 2>&1; then
    echo
    ok "Instalação concluída!"
    echo
    echo "  Acesse:   https://$DOMAIN"
    echo "  Login:    o e-mail e a senha de administrador que você digitou"
    echo
    echo "  Próximo passo: menu Conexão > escaneie o QR Code com o WhatsApp."
    relatar "Instalação concluída" done
    exit 0
  fi
  sleep 10
done
trap - ERR
relatar "Sistema ligado, aguardando o domínio apontar para o servidor" done
echo
aviso "O sistema está ligado, mas https://$DOMAIN ainda não respondeu."
echo "Normalmente é o domínio que ainda não aponta para este servidor (${IP_SERVIDOR:-este IP})."
echo "Quando o DNS atualizar, o cadeado é criado sozinho em alguns minutos. Não precisa reinstalar."
echo "Para conferir depois: curl -I https://$DOMAIN"
