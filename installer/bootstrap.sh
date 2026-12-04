#!/usr/bin/env bash
# Instalação em um comando: baixa o sistema pronto e roda o instalador.
#   curl -fsSL https://SEU-DOMINIO/api/releases/instalar | sudo bash -s CODIGO
set -euo pipefail
CODIGO="${1:-${CODIGO:-}}"
ORIGEM="__ORIGEM__"
DESTINO=/opt/pulsezoom
[ "$(id -u)" -eq 0 ] || { echo "Rode com sudo: curl -fsSL $ORIGEM/api/releases/instalar | sudo bash -s SEU-CODIGO"; exit 1; }
[ -n "$CODIGO" ] || { echo "Faltou o código de instalação. Use: curl -fsSL $ORIGEM/api/releases/instalar | sudo bash -s SEU-CODIGO"; exit 1; }
command -v curl >/dev/null && command -v unzip >/dev/null || { apt-get update -qq && apt-get install -y -qq curl unzip >/dev/null; }

echo "Baixando o sistema..."
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
CODE=$(curl -sS --retry 3 --max-time 600 -w '%{http_code}' -H "Authorization: Bearer $CODIGO" -o "$TMP/pacote.zip" "$ORIGEM/api/releases/download")
case "$CODE" in
  200) ;;
  401) echo "Código de instalação inválido. Confira o comando enviado pelo vendedor."; exit 1 ;;
  403) echo "Este código de instalação foi desativado. Fale com o vendedor."; exit 1 ;;
  *) echo "Não foi possível baixar (erro $CODE). Tente de novo em alguns minutos."; exit 1 ;;
esac
unzip -q "$TMP/pacote.zip" -d "$TMP" || { echo "O arquivo baixado veio incompleto. Rode o comando de novo."; exit 1; }

mkdir -p "$DESTINO"
rsync -a --exclude '.env' --exclude 'copias/' "$TMP/pulsezoom/" "$DESTINO/" 2>/dev/null || cp -a "$TMP/pulsezoom/." "$DESTINO/"
chmod +x "$DESTINO"/*.sh
for f in "$DESTINO/atualizacao.conf" "$DESTINO/backend/atualizacao.conf"; do
  printf 'UPDATE_URL=%s\nUPDATE_TOKEN=%s\n' "$ORIGEM" "$CODIGO" > "$f"
done
echo "Sistema salvo em $DESTINO"
exec bash "$DESTINO/instalar.sh"
