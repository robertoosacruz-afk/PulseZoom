#!/usr/bin/env bash
# Atualiza o sistema mantendo dados, senhas e conexão do WhatsApp.
set -euo pipefail
cd "$(dirname "$0")"
[ "$(id -u)" -eq 0 ] || { echo "Rode como administrador: sudo bash atualizar.sh"; exit 1; }
[ -f .env ] || { echo "Arquivo .env não encontrado. Rode primeiro: sudo bash instalar.sh"; exit 1; }
echo "Fazendo cópia de segurança do banco antes de atualizar..."
mkdir -p copias
docker compose exec -T mongo mongodump --archive --gzip --db pulsezoom > "copias/banco-$(date +%Y%m%d-%H%M).gz" || echo "Aviso: backup do banco falhou, seguindo com a atualização."
ls -1t copias/banco-*.gz 2>/dev/null | tail -n +8 | xargs -r rm -f
echo "Atualizando..."
docker compose pull --quiet mongo web agendador || true
docker compose build backend
docker compose up -d --remove-orphans
docker image prune -f >/dev/null
DIR="$(pwd)"
chmod +x "$DIR"/*.sh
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
echo "Pronto! Sistema atualizado."
