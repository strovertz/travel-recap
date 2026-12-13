#!/usr/bin/env bash
# Gera o config.json do front a partir dos exports das stacks (travel-UserPoolClientId, travel-AuthDomain).
#
# Uso: scripts/deploy/web-config.sh [arquivo-de-saída] (padrão: web/config.json)
# Variáveis: DOMAIN (padrão travel.spoolnet.dev), AWS_REGION (padrão us-east-1).
set -euo pipefail

OUT="${1:-$(dirname "$0")/../../web/config.json}"
DOMAIN="${DOMAIN:-travel.spoolnet.dev}"
REGION="${AWS_REGION:-${AWS_DEFAULT_REGION:-us-east-1}}"
export AWS_PAGER=""

export_value() {
  local v
  v=$(aws cloudformation list-exports --region "$REGION" \
        --query "Exports[?Name=='$1'].Value | [0]" --output text)
  [[ -n "$v" && "$v" != None ]] || { echo "[web-config] export ausente: $1" >&2; exit 1; }
  printf '%s' "$v"
}

client_id=$(export_value travel-UserPoolClientId)
auth_domain=$(export_value travel-AuthDomain)

# O export pode vir como URL completa, como host ou só como prefixo do domínio Cognito.
case "$auth_domain" in
  https://*) ;;
  *.*) auth_domain="https://${auth_domain}" ;;
  *) auth_domain="https://${auth_domain}.auth.${REGION}.amazoncognito.com" ;;
esac
auth_domain="${auth_domain%/}"

app_url="https://${DOMAIN}/"
mkdir -p "$(dirname "$OUT")"
jq -n --arg d "$auth_domain" --arg c "$client_id" --arg u "$app_url" \
  '{apiBase: "/api", auth: {mode: "cognito", domain: $d, clientId: $c, redirectUri: $u, logoutUri: $u}}' >"$OUT"
echo "[web-config] gerado $OUT" >&2
cat "$OUT" >&2
