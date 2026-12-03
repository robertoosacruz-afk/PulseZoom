#!/usr/bin/env bash
# Instalador do sistema de multiatendimento WhatsApp (Ubuntu/Debian).
set -euo pipefail
cd "$(dirname "$0")"

VERDE='\033[1;32m'; AMARELO='\033[1;33m'; VERMELHO='\033[1;31m'; NC='\033[0m'
ok()   { echo -e "${VERDE}✔ $*${NC}"; }
info() { echo -e "${AMARELO}➜ $*${NC}"; }
erro() { echo -e "${VERMELHO}✖ $*${NC}"; exit 1; }

[ "$(id -u)" -eq 0 ] || erro "Rode como administrador: sudo bash instalar.sh"
command -v apt-get >/dev/null || erro "Este instalador funciona em Ubuntu ou Debian."

echo -e "${VERDE}"
echo "=============================================="
echo "   Instalação do Sistema de Multiatendimento  "
echo "=============================================="
echo -e "${NC}"

info "Instalando ferramentas básicas..."
apt-get update -qq
apt-get install -y -qq curl ca-certificates openssl dnsutils >/dev/null
ok "Ferramentas instaladas"

if ! command -v docker >/dev/null; then
  info "Instalando o Docker (pode levar alguns minutos)..."
  curl -fsSL https://get.docker.com | sh >/dev/null
fi
systemctl enable --now docker >/dev/null 2>&1 || true
docker compose version >/dev/null 2>&1 || erro "Docker Compose não encontrado. Rode de novo o instalador."
ok "Docker pronto"

MEM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
if [ "$MEM_MB" -lt 3500 ] && ! swapon --show | grep -q .; then
  info "Servidor com pouca memória (${MEM_MB} MB): criando 4 GB de memória extra (swap)..."
  fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  ok "Swap criado"
fi

if [ -f .env ]; then
  ok "Configuração anterior encontrada (.env): mantendo domínio e senhas."
  DOMAIN=$(grep '^DOMAIN=' .env | cut -d= -f2-)
else
  echo
  read -rp "Domínio do sistema (ex.: atendimento.suaempresa.com.br): " DOMAIN
  DOMAIN=$(echo "$DOMAIN" | sed -E 's#^https?://##; s#/.*$##' | tr 'A-Z' 'a-z')
  [ -n "$DOMAIN" ] || erro "Informe o domínio."
  read -rp "E-mail do administrador: " ADMIN_EMAIL
  [[ "$ADMIN_EMAIL" == *@*.* ]] || erro "E-mail inválido."
  while true; do
    read -rsp "Senha do administrador (mínimo 8 caracteres): " P1; echo
    read -rsp "Repita a senha: " P2; echo
    [ "$P1" = "$P2" ] || { echo "As senhas não conferem, tente de novo."; continue; }
    [ "${#P1}" -ge 8 ] || { echo "A senha precisa de pelo menos 8 caracteres."; continue; }
    break
  done

  if grep -qw avx /proc/cpuinfo; then MONGO_IMAGE=mongo:7; else MONGO_IMAGE=mongo:4.4; fi
  {
    echo "DOMAIN=$DOMAIN"
    echo "ADMIN_EMAIL=$ADMIN_EMAIL"
    echo "ADMIN_PASSWORD=${P1//\$/\$\$}"
    echo "JWT_SECRET=$(openssl rand -hex 32)"
    echo "WEBHOOK_CRON_SECRET=$(openssl rand -hex 24)"
    echo "MONGO_IMAGE=$MONGO_IMAGE"
    echo "TZ=America/Sao_Paulo"
  } > .env
  chmod 600 .env
  ok "Configuração salva"
fi

IP_SERVIDOR=$(curl -fsS https://api.ipify.org || true)
IP_DOMINIO=$(dig +short "$DOMAIN" A | tail -n1 || true)
if [ -n "$IP_SERVIDOR" ] && [ "$IP_SERVIDOR" != "$IP_DOMINIO" ]; then
  echo -e "${AMARELO}Atenção: o domínio $DOMAIN aponta para '${IP_DOMINIO:-nada}', mas este servidor é $IP_SERVIDOR.${NC}"
  echo "O cadeado (HTTPS) só funciona quando o domínio apontar para este servidor."
  read -rp "Continuar mesmo assim? (s/N) " R
  [[ "$R" =~ ^[sS]$ ]] || erro "Ajuste o DNS (registro A) e rode o instalador de novo."
fi

if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
  ok "Portas 80 e 443 liberadas no firewall"
fi

info "Ativando a atualização automática (todo dia às 4h)..."
chmod +x "$(pwd)"/*.sh
cat > /etc/systemd/system/pulsezoom-atualizacao.service <<UNIT
[Unit]
Description=Atualizacao automatica do sistema de multiatendimento
After=docker.service network-online.target

[Service]
Type=oneshot
WorkingDirectory=$(pwd)
ExecStart=/bin/bash $(pwd)/auto-atualizar.sh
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
systemctl enable --now pulsezoom-atualizacao.timer >/dev/null
ok "Atualização automática ativada"

info "Montando o sistema (a primeira vez leva de 10 a 20 minutos)..."
docker compose up -d --build

info "Aguardando o sistema ficar no ar..."
for _ in $(seq 1 60); do
  if curl -fsS "https://$DOMAIN/api/branding" >/dev/null 2>&1; then
    echo
    ok "Instalação concluída!"
    echo
    echo "  Acesse:   https://$DOMAIN"
    echo "  Login:    o e-mail e a senha de administrador que você digitou"
    echo
    echo "  Próximo passo: menu Conexão > escaneie o QR Code com o WhatsApp."
    exit 0
  fi
  sleep 10
done
echo -e "${AMARELO}O sistema subiu, mas ainda não respondeu em https://$DOMAIN.${NC}"
echo "Confira se o domínio aponta para este servidor e veja os registros com:"
echo "  docker compose logs --tail 50 web backend"
