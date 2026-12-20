#!/usr/bin/env bash
# Gera o pacote para vender: dist/pulsezoom-instalador.zip (rode dentro da pasta do projeto: bash installer/gerar-pacote.sh)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/dist"; PKG="$(mktemp -d)/pulsezoom"
mkdir -p "$PKG" "$OUT"

rsync -a --exclude '__pycache__' --exclude 'tests' --exclude 'data' --exclude '.env' --exclude 'pytest.ini' --exclude 'release' \
  "$ROOT/backend/" "$PKG/backend/"
cp "$ROOT/installer/"{docker-compose.yml,backend.Dockerfile,Caddyfile,instalar.sh,atualizar.sh,auto-atualizar.sh,comandos.sh,diagnostico.sh,verificar.sh,bootstrap.sh,TUTORIAL-INSTALACAO.md} "$PKG/"
VERSION="$(date -u +%Y.%m.%d-%H%M)"
echo "$VERSION" > "$PKG/VERSION"
TOKEN="$(cat "$ROOT/installer/update-token.txt")"
# The client's own code is written here by the one-line installer (bootstrap.sh).
printf 'UPDATE_URL=%s\nUPDATE_TOKEN=\n' "${UPDATE_URL:-https://pulsezoom.online}" > "$PKG/atualizacao.conf"
cp "$PKG/VERSION" "$PKG/atualizacao.conf" "$PKG/backend/"
chmod +x "$PKG/"*.sh

# Lean, pinned dependency list for the client's server (no hosted-only libraries).
cp "$ROOT/installer/requirements.txt" "$PKG/backend/requirements.txt"

# Screens are built here, once, so client servers never compile anything.
WORK="$(mktemp -d)/frontend"
rsync -a --exclude 'node_modules' --exclude 'build' --exclude '.env' "$ROOT/frontend/" "$WORK/"
ln -s "$ROOT/frontend/node_modules" "$WORK/node_modules"
python3 - "$WORK/public/index.html" <<'EOF'
import re, sys
p = sys.argv[1]
s = open(p, encoding="utf-8").read()
s = re.sub(r"<script\b[^>]*>(?:(?!</script>).)*?(posthog|emergent)(?:(?!</script>).)*?</script>\s*", "", s, flags=re.S)
s = re.sub(r'<script src="https://assets\.emergent\.sh[^"]*"></script>\s*', "", s)
open(p, "w", encoding="utf-8").write(s)
EOF
echo "Montando as telas..."
(cd "$WORK" && REACT_APP_BACKEND_URL="" GENERATE_SOURCEMAP=false NODE_OPTIONS=--max-old-space-size=3072 yarn -s build >/tmp/pacote-build.log 2>&1) \
  || { tail -30 /tmp/pacote-build.log; echo "Falha ao montar as telas"; exit 1; }
mkdir -p "$PKG/frontend" && cp -a "$WORK/build" "$PKG/frontend/build"

# Printable tutorial (open in the browser and use "Imprimir > Salvar como PDF").
python3 - "$ROOT/installer/TUTORIAL-INSTALACAO.md" "$PKG/TUTORIAL-INSTALACAO.html" <<'EOF'
import sys
from markdown_it import MarkdownIt
body = MarkdownIt("commonmark").enable("table").render(open(sys.argv[1], encoding="utf-8").read())
css = """body{font-family:system-ui,Segoe UI,Arial,sans-serif;max-width:860px;margin:40px auto;padding:0 20px;color:#1f2937;line-height:1.6}
h1{color:#047857;border-bottom:3px solid #10b981;padding-bottom:8px}h2{color:#065f46;margin-top:36px;border-bottom:1px solid #e5e7eb;padding-bottom:4px}
code{background:#f3f4f6;padding:2px 6px;border-radius:4px;font-size:.92em}pre{background:#0f172a;color:#e2e8f0;padding:14px;border-radius:8px;overflow:auto}
pre code{background:none;color:inherit;padding:0}table{border-collapse:collapse;width:100%;margin:12px 0}th,td{border:1px solid #d1d5db;padding:8px;text-align:left;vertical-align:top}
th{background:#ecfdf5}blockquote{border-left:4px solid #f59e0b;background:#fffbeb;margin:12px 0;padding:8px 14px}hr{border:0;border-top:1px solid #e5e7eb;margin:28px 0}
@media print{pre{white-space:pre-wrap}h2{page-break-after:avoid}}"""
open(sys.argv[2], "w", encoding="utf-8").write(f'<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Tutorial de Instalação</title><style>{css}</style></head><body>{body}</body></html>')
EOF
cp "$PKG/TUTORIAL-INSTALACAO.html" "$ROOT/installer/TUTORIAL-INSTALACAO.md" "$OUT/"

rm -f "$OUT/pulsezoom-instalador.zip"
(cd "$(dirname "$PKG")" && zip -qr "$OUT/pulsezoom-instalador.zip" pulsezoom)
# Published with the hosted app: client servers download it at 4am (see backend/releases.py).
REL="$ROOT/backend/release"; mkdir -p "$REL"
cp "$OUT/pulsezoom-instalador.zip" "$REL/"
rm -f "$REL/install-code.txt"
cp "$ROOT/installer/bootstrap.sh" "$ROOT/installer/verificar.sh" "$REL/"
printf '%s' "$TOKEN" | sha256sum | cut -d' ' -f1 > "$REL/token.sha256"
printf '{"version": "%s", "sha256": "%s"}\n' "$VERSION" "$(sha256sum "$REL/pulsezoom-instalador.zip" | cut -d' ' -f1)" > "$REL/version.json"
echo "Pacote gerado: $OUT/pulsezoom-instalador.zip ($(du -h "$OUT/pulsezoom-instalador.zip" | cut -f1)) - versão $VERSION"
echo "Publique o app (Deploy) para os clientes receberem esta versão às 4h."
