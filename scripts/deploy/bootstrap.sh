#!/usr/bin/env bash
# Deploy manual (uma vez, com credenciais de administrador) das stacks travel-bootstrap e travel-budget.
#
# Uso:
#   scripts/deploy/bootstrap.sh --budget-email voce@exemplo.com [opções]
#
# Opções:
#   --budget-email E        e-mail que recebe os alertas do budget (obrigatório, exceto com --skip-budget)
#   --repo OWNER/REPO       repositório GitHub autorizado na role de deploy (padrão strovertz/travel-recap)
#   --oidc-provider-arn A   reaproveita um provider OIDC do GitHub já existente na conta
#   --skip-budget           só a stack de bootstrap
#   --set-gh-vars           grava AWS_DEPLOY_ROLE_ARN e ARTIFACTS_BUCKET no environment "prod" com o gh CLI
#   -h, --help
#
# Parâmetros extras de infra/params/prod.json também são aplicados (ver deploy-stack.sh).
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
REGION="${AWS_REGION:-us-east-1}"
export AWS_REGION="$REGION" AWS_PAGER=""

REPO="strovertz/travel-recap"; EMAIL=""; OIDC_ARN=""; SKIP_BUDGET=false; SET_GH=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --budget-email) EMAIL="$2"; shift 2 ;;
    --repo) REPO="$2"; shift 2 ;;
    --oidc-provider-arn) OIDC_ARN="$2"; shift 2 ;;
    --skip-budget) SKIP_BUDGET=true; shift ;;
    --set-gh-vars) SET_GH=true; shift ;;
    -h|--help) sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "opção desconhecida: $1" >&2; exit 2 ;;
  esac
done
[[ "$SKIP_BUDGET" == true || -n "$EMAIL" ]] || { echo "--budget-email é obrigatório" >&2; exit 2; }

account=$(aws sts get-caller-identity --query Account --output text)
echo "[bootstrap] conta $account, região $REGION, repositório $REPO" >&2

args=("GitHubRepo=$REPO")
if [[ -n "$OIDC_ARN" ]]; then
  args+=("CreateOidcProvider=false" "ExistingOidcProviderArn=$OIDC_ARN")
else
  # Só pode existir um provider OIDC do GitHub por conta: reaproveita se já houver.
  found=$(aws iam list-open-id-connect-providers \
    --query "OpenIDConnectProviderList[?ends_with(Arn, 'oidc-provider/token.actions.githubusercontent.com')].Arn | [0]" --output text)
  if [[ -n "$found" && "$found" != None ]]; then
    echo "[bootstrap] reaproveitando provider OIDC existente: $found" >&2
    args+=("CreateOidcProvider=false" "ExistingOidcProviderArn=$found")
  fi
fi
"$HERE/deploy-stack.sh" travel-bootstrap "$ROOT/infra/bootstrap.yaml" "${args[@]}"

exp() { aws cloudformation list-exports --query "Exports[?Name=='$1'].Value | [0]" --output text; }
ROLE_ARN=$(exp travel-DeployRoleArn); BUCKET=$(exp travel-ArtifactsBucket)

if [[ "$SKIP_BUDGET" != true ]]; then
  "$HERE/deploy-stack.sh" travel-budget "$ROOT/infra/budget.yaml" \
    "AlertEmail=$EMAIL" "DeployRoleName=${ROLE_ARN##*/}"
  echo "[bootstrap] confirme a assinatura do SNS no e-mail $EMAIL" >&2
fi

if [[ "$SET_GH" == true ]]; then
  gh variable set AWS_DEPLOY_ROLE_ARN --env prod --repo "$REPO" --body "$ROLE_ARN"
  gh variable set ARTIFACTS_BUCKET --env prod --repo "$REPO" --body "$BUCKET"
fi

cat >&2 <<MSG

[bootstrap] pronto.
  Role de deploy:      $ROLE_ARN
  Bucket de artefatos: $BUCKET
Configure no GitHub (Settings > Environments > prod > Variables), se não usou --set-gh-vars:
  AWS_DEPLOY_ROLE_ARN = $ROLE_ARN
  ARTIFACTS_BUCKET    = $BUCKET   (opcional; o workflow lê o export travel-ArtifactsBucket)
  DOMAIN              = travel.spoolnet.dev (opcional)
MSG
