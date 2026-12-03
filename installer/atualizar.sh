#!/usr/bin/env bash
# Atualiza o sistema mantendo dados, senhas e conexão do WhatsApp.
set -euo pipefail
cd "$(dirname "$0")"
[ "$(id -u)" -eq 0 ] || { echo "Rode como administrador: sudo bash atualizar.sh"; exit 1; }
[ -f .env ] || { echo "Arquivo .env não encontrado. Rode primeiro: sudo bash instalar.sh"; exit 1; }
echo "Fazendo cópia de segurança do banco antes de atualizar..."
mkdir -p copias
docker compose exec -T mongo mongodump --archive --gzip --db pulsezoom > "copias/banco-$(date +%Y%m%d-%H%M).gz"
echo "Atualizando (pode levar alguns minutos)..."
docker compose up -d --build
docker image prune -f >/dev/null
echo "Pronto! Sistema atualizado."
