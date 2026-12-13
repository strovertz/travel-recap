#!/usr/bin/env bash
# Publica o site montado por stage-site.sh no bucket com cabeçalhos de cache por tipo de arquivo.
#
# Uso: scripts/deploy/sync-site.sh <diretório> <bucket>
#
#   no-cache              index.html, recap/index.html, config.json, sw.js, manifest.webmanifest
#   30 dias               fontes (woff/woff2) e ícones/imagens (icons/, recap/brand/, png/svg/webp/ico)
#   1 dia                 recap/data/*.js (bases de aeroportos e mapa, grandes e raramente mudam)
#   5 minutos             demais js/css
#   1 hora                o resto
# Cada passada usa --delete restrito aos próprios filtros, então arquivos removidos somem do bucket.
set -euo pipefail

[[ $# -eq 2 ]] || { sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
DIR="${1%/}"; BUCKET="$2"
[[ -f "$DIR/index.html" ]] || { echo "[sync-site] $DIR não parece um site montado" >&2; exit 1; }
export AWS_PAGER=""

NOCACHE=(index.html recap/index.html config.json sw.js manifest.webmanifest)
LONG=("*.woff" "*.woff2" "icons/*" "recap/brand/*" "*.png" "*.svg" "*.webp" "*.ico" "*.jpg")
DATA=("recap/data/*")
SHORT=("*.js" "*.css")

inc() { local a=() p; for p in "$@"; do a+=(--include "$p"); done; printf '%s\n' "${a[@]}"; }
exc() { local a=() p; for p in "$@"; do a+=(--exclude "$p"); done; printf '%s\n' "${a[@]}"; }

pass() { # pass <cache-control> <args de filtro...>
  local cc="$1"; shift
  aws s3 sync "$DIR" "s3://$BUCKET" --delete --only-show-errors --cache-control "$cc" "$@"
}

mapfile -t I_NOCACHE < <(inc "${NOCACHE[@]}"); mapfile -t E_NOCACHE < <(exc "${NOCACHE[@]}")
mapfile -t I_LONG < <(inc "${LONG[@]}");       mapfile -t E_LONG < <(exc "${LONG[@]}")
mapfile -t I_DATA < <(inc "${DATA[@]}");       mapfile -t E_DATA < <(exc "${DATA[@]}")
mapfile -t I_SHORT < <(inc "${SHORT[@]}");     mapfile -t E_SHORT < <(exc "${SHORT[@]}")

# A ordem importa: os arquivos com cache curto/sem cache sobem por último, então o HTML novo
# só aparece quando os assets que ele referencia já estão no bucket.
pass "public, max-age=2592000" --exclude "*" "${I_LONG[@]}" "${E_NOCACHE[@]}"
pass "public, max-age=86400" --exclude "*" "${I_DATA[@]}"
pass "public, max-age=3600" "${E_LONG[@]}" "${E_DATA[@]}" "${E_SHORT[@]}" "${E_NOCACHE[@]}"
pass "public, max-age=300" --exclude "*" "${I_SHORT[@]}" "${E_DATA[@]}" "${E_NOCACHE[@]}"
pass "no-cache" --exclude "*" "${I_NOCACHE[@]}"

# O mimetypes do CLI não conhece .webmanifest.
if [[ -f "$DIR/manifest.webmanifest" ]]; then
  aws s3 cp --only-show-errors "$DIR/manifest.webmanifest" "s3://$BUCKET/manifest.webmanifest" \
    --content-type application/manifest+json --cache-control no-cache
fi
echo "[sync-site] publicado em s3://$BUCKET" >&2
