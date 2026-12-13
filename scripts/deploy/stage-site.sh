#!/usr/bin/env bash
# Monta o site estático para publicação:
#   <saída>/            ← web/ (app de gestão)
#   <saída>/recap/      ← index.html, data/ e brand/ da raiz (recap público)
#
# Uso: scripts/deploy/stage-site.sh [diretório-de-saída] (padrão: .site)
# Não copia web/config.json (gerado por web-config.sh direto na saída).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="${1:-$ROOT/.site}"

[[ -f "$ROOT/web/index.html" ]] || { echo "[stage-site] web/index.html não existe" >&2; exit 1; }
case "$OUT" in ""|/|"$ROOT"|"$ROOT/web") echo "[stage-site] saída inválida: $OUT" >&2; exit 1 ;; esac

rm -rf "$OUT"
mkdir -p "$OUT/recap"
cp -R "$ROOT/web/." "$OUT/"
# Versão do service worker = commit, para que todo deploy invalide o cache offline.
SW_VERSION="${GITHUB_SHA:-$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || date +%s)}"
sed -i.bak "s/^const VERSION = '[^']*';/const VERSION = '${SW_VERSION:0:12}';/" "$OUT/sw.js" && rm -f "$OUT/sw.js.bak"
rm -f "$OUT/config.json"
find "$OUT" \( -name '.DS_Store' -o -name '*.map' -o -name '*.test.*' \) -type f -delete

cp "$ROOT/index.html" "$OUT/recap/index.html"
cp -R "$ROOT/data" "$OUT/recap/data"
cp -R "$ROOT/brand" "$OUT/recap/brand"

echo "[stage-site] $(find "$OUT" -type f | wc -l | tr -d ' ') arquivos em $OUT ($(du -sh "$OUT" | cut -f1))" >&2
