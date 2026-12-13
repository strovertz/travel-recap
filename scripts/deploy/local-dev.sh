#!/usr/bin/env bash
# Sobe o servidor de desenvolvimento (API em memória + web/ + recap em /recap/) com dados de exemplo.
#
# Uso: scripts/deploy/local-dev.sh [--no-seed] [--port N]
# Login de dev: o front usa X-Auth-Token "dev:<sub>:<email>:<nome>" (AUTH_MODE=dev).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PORT="${PORT:-8787}"; SEED=1
while [[ $# -gt 0 ]]; do
  case "$1" in
    --no-seed) SEED=0; shift ;;
    --port) PORT="$2"; shift 2 ;;
    -h|--help) sed -n '2,5p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "opção desconhecida: $1" >&2; exit 2 ;;
  esac
done

command -v node >/dev/null || { echo "Node.js 22+ é necessário" >&2; exit 1; }
major=$(node -p 'process.versions.node.split(".")[0]')
(( major >= 22 )) || { echo "Node.js 22+ é necessário (atual: $(node -v))" >&2; exit 1; }

cd "$ROOT/api"
if [[ ! -d node_modules ]]; then npm ci --no-audit --no-fund; fi

seed_args=()
if [[ "$SEED" == 1 ]]; then seed_args=(--seed); fi

echo "[local-dev] http://localhost:$PORT/  (recap em /recap/, API em /api)" >&2
exec env PORT="$PORT" SEED="$SEED" AUTH_MODE=dev DB_MODE=memory \
  APP_URL="http://localhost:$PORT" SES_FROM="travel@localhost" \
  node dev/server.mjs "${seed_args[@]}"
