#!/usr/bin/env bash
# Deploy idempotente de uma stack CloudFormation via change set.
#
# Uso:
#   scripts/deploy/deploy-stack.sh <stack-name> <template.yaml> [Chave=Valor ...]
#
# Parâmetros vêm de (em ordem de precedência crescente):
#   1. infra/params/prod.json (ou $PARAMS_FILE), aceitando os formatos:
#        - lista CloudFormation: [{"ParameterKey":"K","ParameterValue":"V"}, ...]
#        - objeto plano: {"K":"V"} (vale para todas as stacks)
#        - objeto por stack (formato de infra/params/prod.json):
#            {"travel-data":{"template":"infra/data.yaml","parameters":{"K":"V"}}, ...}
#          (a chave também pode ser o nome sem "travel-", e "parameters" pode ser omitido)
#        - {"Parameters":{"K":"V"}} (vale para todas as stacks)
#   2. argumentos Chave=Valor na linha de comando.
# Só são enviados os parâmetros que o template declara, então é seguro passar um superconjunto.
#
# Variáveis opcionais:
#   AWS_REGION (padrão us-east-1), PARAMS_FILE, TEMPLATE_BUCKET (bucket para templates > 51.200 bytes),
#   TEMPLATE_PREFIX (padrão templates/<git-sha>), STACK_TAGS (padrão "app=travel cost-center=personal").
set -euo pipefail

usage() { sed -n '2,22p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
[[ $# -ge 2 ]] || usage

STACK="$1"; TEMPLATE="$2"; shift 2
REGION="${AWS_REGION:-${AWS_DEFAULT_REGION:-us-east-1}}"
PARAMS_FILE="${PARAMS_FILE:-$(dirname "$0")/../../infra/params/prod.json}"
STACK_TAGS="${STACK_TAGS:-app=travel cost-center=personal}"
SHORT="${STACK#travel-}"
export AWS_REGION="$REGION" AWS_PAGER=""

log() { printf '[deploy-stack %s] %s\n' "$STACK" "$*" >&2; }
die() { log "ERRO: $*"; exit 1; }
cfn() { aws cloudformation --region "$REGION" "$@"; }

[[ -f "$TEMPLATE" ]] || die "template não encontrado: $TEMPLATE"
command -v jq >/dev/null || die "jq é necessário"

# --- template: corpo inline ou URL no S3 (limite de 51.200 bytes para template-body) ---
TEMPLATE_ARGS=()
size=$(wc -c <"$TEMPLATE")
if (( size > 51200 )); then
  [[ -n "${TEMPLATE_BUCKET:-}" ]] || die "template com ${size} bytes exige TEMPLATE_BUCKET"
  key="${TEMPLATE_PREFIX:-templates/$(git rev-parse --short=12 HEAD 2>/dev/null || date +%s)}/$(basename "$TEMPLATE")"
  aws s3 cp --only-show-errors "$TEMPLATE" "s3://${TEMPLATE_BUCKET}/${key}"
  TEMPLATE_ARGS=(--template-url "https://${TEMPLATE_BUCKET}.s3.${REGION}.amazonaws.com/${key}")
else
  TEMPLATE_ARGS=(--template-body "file://${TEMPLATE}")
fi

# --- parâmetros ---
declared=$(cfn get-template-summary "${TEMPLATE_ARGS[@]}" --query 'Parameters[].ParameterKey' --output json)

file_params='{}'
if [[ -f "$PARAMS_FILE" ]]; then
  file_params=$(jq -c --arg s "$SHORT" --arg full "$STACK" '
    def scal: with_entries(select(.value | type != "object" and type != "array")) | map_values(tostring);
    def stack($o): if ($o | type) == "object" then (($o | scal) + (($o.parameters // $o.Parameters // {}) | scal)) else {} end;
    if type == "array" then map({key: .ParameterKey, value: (.ParameterValue | tostring)}) | from_entries
    elif type == "object" then
      (scal) + ((.Parameters // {}) | scal) + stack(.[$s]) + stack(.[$full])
      | del(.template)
    else {} end' "$PARAMS_FILE")
fi

cli_params='{}'
for kv in "$@"; do
  [[ "$kv" == *=* ]] || die "argumento inválido (esperado Chave=Valor): $kv"
  cli_params=$(jq -c --arg k "${kv%%=*}" --arg v "${kv#*=}" '. + {($k): $v}' <<<"$cli_params")
done

PARAMS_JSON=$(jq -c -n --argjson f "$file_params" --argjson c "$cli_params" --argjson d "$declared" '
  ($f + $c) | to_entries | map(select(.key as $k | $d | index($k)))
  | map({ParameterKey: .key, ParameterValue: .value})')
# Valores de exemplo de prod.json (ALERT_EMAIL, COGNITO_DOMAIN_PREFIX, api/GIT_SHA.zip...) precisam ser sobrescritos.
placeholders=$(jq -r 'map(select(.ParameterValue | test("^[A-Z][A-Z0-9_]+$") or test("GIT_SHA"))) | map(.ParameterKey) | join(", ")' <<<"$PARAMS_JSON")
[[ -z "$placeholders" ]] || die "parâmetros com valor de exemplo (passe Chave=Valor ou edite $PARAMS_FILE): $placeholders"
log "parâmetros: $(jq -r 'map(.ParameterKey) | join(", ")' <<<"$PARAMS_JSON")"

read -r -a TAG_ARGS <<<"$(for t in $STACK_TAGS; do printf 'Key=%s,Value=%s ' "${t%%=*}" "${t#*=}"; done)"

# --- estado atual da stack ---
status=$(cfn describe-stacks --stack-name "$STACK" --query 'Stacks[0].StackStatus' --output text 2>/dev/null || echo NONE)
log "status atual: $status"
case "$status" in
  ROLLBACK_COMPLETE|ROLLBACK_FAILED|REVIEW_IN_PROGRESS)
    # Criação anterior falhou: a stack não pode ser atualizada, só apagada e recriada.
    log "apagando stack em $status para recriar"
    cfn delete-stack --stack-name "$STACK"
    cfn wait stack-delete-complete --stack-name "$STACK"
    status=NONE ;;
  *_IN_PROGRESS)
    die "stack ocupada ($status); tente de novo quando terminar" ;;
esac
if [[ "$status" == NONE ]]; then CS_TYPE=CREATE; else CS_TYPE=UPDATE; fi

# --- change set ---
CS_NAME="deploy-$(date -u +%Y%m%d%H%M%S)-${GITHUB_RUN_ID:-local}"
log "criando change set $CS_NAME ($CS_TYPE)"
cfn create-change-set \
  --stack-name "$STACK" --change-set-name "$CS_NAME" --change-set-type "$CS_TYPE" \
  "${TEMPLATE_ARGS[@]}" --parameters "$PARAMS_JSON" \
  --capabilities CAPABILITY_IAM CAPABILITY_NAMED_IAM CAPABILITY_AUTO_EXPAND \
  --tags "${TAG_ARGS[@]}" >/dev/null

if ! cfn wait change-set-create-complete --stack-name "$STACK" --change-set-name "$CS_NAME" 2>/dev/null; then
  reason=$(cfn describe-change-set --stack-name "$STACK" --change-set-name "$CS_NAME" --query 'StatusReason' --output text)
  if [[ "$reason" == *"didn't contain changes"* || "$reason" == *"No updates are to be performed"* ]]; then
    log "sem mudanças; nada a fazer"
    cfn delete-change-set --stack-name "$STACK" --change-set-name "$CS_NAME"
    exit 0
  fi
  die "falha ao criar change set: $reason"
fi

log "resumo do change set:"
cfn describe-change-set --stack-name "$STACK" --change-set-name "$CS_NAME" \
  --query 'Changes[].ResourceChange.{Acao:Action,Recurso:LogicalResourceId,Tipo:ResourceType,Substitui:Replacement}' \
  --output table >&2
replacing=$(cfn describe-change-set --stack-name "$STACK" --change-set-name "$CS_NAME" \
  --query "Changes[?ResourceChange.Replacement=='True'].ResourceChange.LogicalResourceId" --output text)
if [[ -n "$replacing" && "$replacing" != None ]]; then
  log "ATENÇÃO: recursos serão SUBSTITUÍDOS: $replacing"
  if [[ "${ALLOW_REPLACEMENT:-false}" != true && "$SHORT" == data ]]; then
    cfn delete-change-set --stack-name "$STACK" --change-set-name "$CS_NAME"
    die "substituição na stack de dados bloqueada (defina ALLOW_REPLACEMENT=true para forçar)"
  fi
fi
if [[ "${DRY_RUN:-false}" == true ]]; then
  log "DRY_RUN=true: change set mantido sem executar"; exit 0
fi

log "executando change set"
cfn execute-change-set --stack-name "$STACK" --change-set-name "$CS_NAME"
if [[ "$CS_TYPE" == CREATE ]]; then waiter=stack-create-complete; else waiter=stack-update-complete; fi
if ! cfn wait "$waiter" --stack-name "$STACK"; then
  log "falhou; eventos com erro:"
  cfn describe-stack-events --stack-name "$STACK" --max-items 40 \
    --query "StackEvents[?contains(ResourceStatus,'FAILED')].[Timestamp,LogicalResourceId,ResourceStatus,ResourceStatusReason]" \
    --output table >&2 || true
  die "stack terminou em $(cfn describe-stacks --stack-name "$STACK" --query 'Stacks[0].StackStatus' --output text)"
fi

log "ok; saídas:"
cfn describe-stacks --stack-name "$STACK" --query 'Stacks[0].Outputs[].[OutputKey,OutputValue]' --output table >&2 || true
