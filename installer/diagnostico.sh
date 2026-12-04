#!/usr/bin/env bash
# Junta as informações do servidor num arquivo para enviar ao suporte.
cd "$(dirname "$0")"
OUT="/root/diagnostico-$(date +%Y%m%d-%H%M).txt"
{
  echo "== Sistema";      cat /etc/os-release 2>/dev/null | head -4; uname -m; uptime
  echo "== Memória";      free -m
  echo "== Disco";        df -h /
  echo "== Versão";       cat VERSION 2>/dev/null
  echo "== Domínio";      grep '^DOMAIN=' .env 2>/dev/null; dig +short "$(grep '^DOMAIN=' .env 2>/dev/null | cut -d= -f2)" A 2>/dev/null
  echo "== IP público";   curl -fsS --max-time 10 https://api.ipify.org 2>/dev/null; echo
  echo "== Docker";       docker --version 2>&1; docker compose version 2>&1
  echo "== Containers";   docker compose ps 2>&1
  echo "== Portas";       ss -ltnp '( sport = :80 or sport = :443 )' 2>&1
  echo "== Log backend";  docker compose logs --tail 120 backend 2>&1
  echo "== Log web";      docker compose logs --tail 60 web 2>&1
  echo "== Log mongo";    docker compose logs --tail 30 mongo 2>&1
  echo "== Instalação";   tail -n 150 /var/log/pulsezoom-instalacao.log 2>/dev/null
  echo "== Atualização";  tail -n 40 /var/log/pulsezoom-atualizacao.log 2>/dev/null
} > "$OUT" 2>&1
sed -i -E 's/(PASSWORD|SECRET|TOKEN)=.*/\1=***/' "$OUT"
echo "Diagnóstico salvo em: $OUT"
echo "Envie este arquivo ao suporte (ou copie o conteúdo com: cat $OUT)"
