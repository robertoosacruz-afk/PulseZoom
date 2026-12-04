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
echo "Pronto! Sistema atualizado."
