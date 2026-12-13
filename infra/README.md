# travel — infraestrutura (CloudFormation)

Templates CloudFormation puros (sem SAM/CDK) para o app de viagens. Região única: **us-east-1**
(obrigatória: CloudFront exige ACM e WAF `CLOUDFRONT` em us-east-1). Teto de custo: **US$ 10/mês**
— nada de NAT, VPC, RDS, API Gateway, KMS CMK, Secrets Manager, Shield Advanced ou concorrência provisionada.

| Stack | Arquivo | Quem faz deploy | Exports |
| --- | --- | --- | --- |
| `travel-bootstrap` | `bootstrap.yaml` | admin, manual, uma vez | `travel-ArtifactsBucket`, `travel-DeployRoleArn` |
| `travel-budget` | `budget.yaml` | admin, manual | — |
| `travel-data` | `data.yaml` | admin na 1ª vez, depois CI | `travel-TableName`, `travel-TableArn`, `travel-DocsBucket`, `travel-DocsBucketArn` |
| `travel-auth` | `auth.yaml` | admin na 1ª vez, depois CI | `travel-UserPoolId`, `travel-UserPoolArn`, `travel-UserPoolClientId`, `travel-AuthDomain` |
| `travel-api` | `api.yaml` | CI (a cada deploy) | `travel-FunctionUrlDomain`, `travel-ApiFunctionArn` |
| `travel-edge` | `edge.yaml` | admin na 1ª vez (certificado), depois CI | `travel-DistributionId`, `travel-DistributionDomain`, `travel-SiteBucket` |

Todos os recursos que aceitam tags levam `app=travel` e `cost-center=personal`. Tabela, bucket de documentos,
bucket de artefatos e user pool têm `DeletionPolicy`/`UpdateReplacePolicy: Retain`.

Nomes fixos (a role de deploy é escopada por eles): buckets `travel-artifacts-<conta>`, `travel-docs-<conta>`,
`travel-site-<conta>`; tabela `travel-main`; Lambdas `travel-api` e `travel-reminders`; roles `travel-*`.

`travel-AuthDomain` é a URL completa (`https://<prefixo>.auth.us-east-1.amazoncognito.com`), pronta para o
campo `auth.domain` do `web/config.json`. `travel-FunctionUrlDomain` é só o host (sem `https://` nem `/`).

## Parâmetros (`params/prod.json`)

O arquivo é um objeto por stack: `{ "<stack>": { "template": "...", "parameters": { "Chave": "valor" } } }`.
Para gerar `--parameter-overrides`:

```sh
jq -r '."travel-data".parameters | to_entries | map("\(.key)=\(.value)") | join(" ")' infra/params/prod.json
```

Placeholders a trocar antes do deploy: `ALERT_EMAIL`, `COGNITO_DOMAIN_PREFIX`, `ARTIFACTS_BUCKET`, `GIT_SHA`
(os dois últimos o CI preenche). **Nunca** grave `GoogleClientSecret` no arquivo: passe pela linha de comando
ou por secret do GitHub.

### bootstrap
- `CreateOidcProvider` — `true` cria o provedor OIDC do GitHub; `false` reaproveita um existente (só pode haver um por conta).
- `ExistingOidcProviderArn` — ARN do provedor existente (quando `false`).
- `GitHubRepo` — repositório autorizado (`strovertz/travel-recap`). A confiança aceita só `ref:refs/heads/main` e `environment:prod`.
- `DeployRoleName` — nome da role de deploy (`travel-deploy`).

### budget
- `AlertEmail` — destino dos alertas (50/80/100% real, 100% previsto).
- `BudgetLimitUsd` — limite mensal (10).
- `DeployRoleName` — role que recebe a política `travel-budget-deny` quando o gasto real chega a 100%.

### data
- `AppUrl` — origem permitida no CORS do bucket de documentos (sem barra final).
- `TableName` — `travel-main`.
- `MaxReadRequestUnits` / `MaxWriteRequestUnits` — teto do modo sob demanda (tabela e cada GSI): 50/20. Acima disso o DynamoDB devolve throttling em vez de cobrar.

### auth
- `AppUrl` — callback e logout = `AppUrl + "/"`.
- `DomainPrefix` — prefixo do domínio Cognito (único na região; sem `aws`, `amazon`, `cognito`).
- `GoogleClientId` / `GoogleClientSecret` — opcionais; com o ID preenchido cria o IdP Google. Redirect URI a cadastrar no Google: `https://<prefixo>.auth.us-east-1.amazoncognito.com/oauth2/idpresponse`.

### api
- `ArtifactsBucket`, `ApiCodeKey`, `RemindersCodeKey` — onde o CI subiu os zips (`api/<sha>.zip`, `reminders/<sha>.zip`).
- `AppUrl`, `SesFrom` — viram `APP_URL` e `SES_FROM`. `AUTH_MODE=cognito` e `DB_MODE=dynamo` são fixos no template.
- `SesDomain` / `CreateSesIdentity` — identidade de domínio SES (Easy DKIM). `false` se o domínio já estiver verificado.
- `MaxDocBytes`, `MaxUserBytes` — limites de upload.
- `ApiReservedConcurrency` — concorrência reservada da API (10). Reminders fica fixo em 1.

### edge
- `DomainName` — `travel.spoolnet.dev`.
- `SecurityHeadersMode` — `function` (padrão): CSP/HSTS/nosniff/referrer/permissions-policy aplicados por CloudFront Functions (viewer-response). `policy`: response headers policies próprias (`travel-app`, `travel-recap`). **O plano flat-rate Free não permite response headers policies próprias** (só Business+), por isso o padrão é `function`; o conteúdo dos cabeçalhos é idêntico nos dois modos.
- `EnableWaf` — web ACL com 5 regras (Common, IpReputation, KnownBadInputs, rate limit 300/5 min por IP em `/api/`, corpo > 16 KB em `/api/`). Sem o plano flat-rate, o WAF sozinho custa ~US$ 10/mês: **ou assine o plano Free, ou use `false`**.
- `SubscribeFreePlan` — `true` assina o plano Free via `AWS::PricingPlanManager::Subscription` (exige `EnableWaf=true` e `SecurityHeadersMode=function`; há uma regra no template que valida). `false` = assinar pelo console.
- `ApiRateLimit` — limite do rate-based rule (300).

## Ordem de deploy

```sh
export AWS_REGION=us-east-1
P=infra/params/prod.json
ov() { jq -r --arg s "$1" '.[$s].parameters | to_entries | map("\(.key)=\(.value)") | join(" ")' $P; }

# 1. bootstrap (admin)
aws cloudformation deploy --stack-name travel-bootstrap --template-file infra/bootstrap.yaml \
  --capabilities CAPABILITY_NAMED_IAM --parameter-overrides $(ov travel-bootstrap)

# 2. budget (admin) — confirmar a inscrição SNS no e-mail recebido
aws cloudformation deploy --stack-name travel-budget --template-file infra/budget.yaml \
  --capabilities CAPABILITY_NAMED_IAM --parameter-overrides $(ov travel-budget)

# 3. data e 4. auth
aws cloudformation deploy --stack-name travel-data --template-file infra/data.yaml --parameter-overrides $(ov travel-data)
aws cloudformation deploy --stack-name travel-auth --template-file infra/auth.yaml --parameter-overrides $(ov travel-auth)

# 5. api (precisa dos zips já no bucket de artefatos)
aws cloudformation deploy --stack-name travel-api --template-file infra/api.yaml \
  --capabilities CAPABILITY_NAMED_IAM --parameter-overrides $(ov travel-api) \
  ArtifactsBucket=<bucket> ApiCodeKey=api/<sha>.zip RemindersCodeKey=reminders/<sha>.zip

# 6. edge (fica parado esperando a validação DNS do certificado na 1ª vez)
aws cloudformation deploy --stack-name travel-edge --template-file infra/edge.yaml --parameter-overrides $(ov travel-edge)
```

Depois do 1º deploy o CI (role `travel-deploy`) atualiza `travel-api` (novo código), `travel-edge` e, se mudarem,
`travel-data`/`travel-auth`; sobe o site para `s3://travel-site-<conta>/` (app em `/`, recap em `recap/`) e invalida
a distribuição. A role de deploy **não** pode alterar `travel-bootstrap`/`travel-budget`, apagar stacks nem
mexer em si mesma ou nas roles `travel-budget-*`.

## Passos manuais

1. **Saída `DeployRoleArn`** do bootstrap → variável/secret `AWS_ROLE_ARN` no environment `prod` do GitHub.
2. **E-mail do SNS**: clicar no link de confirmação enviado para `AlertEmail`, senão os alertas não chegam.
3. **Certificado ACM (DNS externo)**: durante o 1º deploy do `travel-edge`, a stack fica em `CREATE_IN_PROGRESS`
   até o CNAME de validação existir. Pegue nome/valor nos eventos da stack ou em
   `aws acm describe-certificate --certificate-arn <arn> --query 'Certificate.DomainValidationOptions[0].ResourceRecord'`
   e crie no DNS de `spoolnet.dev`. Não apague esse CNAME (renovação automática).
4. **DNS do app**: criar `CNAME travel.spoolnet.dev → <DistributionDomain>` (saída do edge).
5. **SES**: criar os 3 CNAMEs DKIM (saída `SesDkimRecords` da stack api). A conta começa no *sandbox* (só envia para
   endereços verificados): pedir saída do sandbox no console do SES para enviar lembretes/convites a qualquer e-mail.
6. **Plano flat-rate Free do CloudFront**: se `SubscribeFreePlan=false`, assinar no console do CloudFront
   (distribuição → *Pricing plan* → Free) depois do deploy, escolhendo a web ACL `travel-edge`. Limites do Free:
   5 behaviors, 5 regras WAF, 1 M requisições e 100 GB/mês, inspeção de corpo de 16 KB, sem response headers
   policies próprias. Contas ainda no AWS Free Tier (plano gratuito de créditos) não podem assinar. Uma distribuição
   assinada não pode ser apagada antes de cancelar o plano.
7. **Google (opcional)**: criar o client OAuth no Google Cloud com o redirect URI acima e redeployar `travel-auth`
   com `GoogleClientId`/`GoogleClientSecret`.
8. **Budget action disparada**: ao chegar a 100% do gasto real, `travel-budget-deny` é anexada à `travel-deploy`
   (CI passa a só ler). Depois de revisar os custos, um admin desanexa a política (console do Budgets →
   *Actions* → reverter, ou `aws iam detach-role-policy`).

## Notas

- CloudFront → function URL usa OAC Lambda; o `edge.yaml` concede `lambda:InvokeFunctionUrl` **e**
  `lambda:InvokeFunction` (com `InvokedViaFunctionUrl`) ao `cloudfront.amazonaws.com`, ambos presos ao ARN da
  distribuição. Entre a criação da distribuição e dessas permissões, `/api/*` responde 403 (só no 1º deploy).
- A OAC sobrescreve `Authorization`: o token vai em `X-Auth-Token`, e requisições com corpo mandam
  `x-amz-content-sha256` (ver `CONTRACT.md`).
- `/recap/*` usa uma CloudFront Function de viewer-request que reescreve `/recap/` → `/recap/index.html`
  (`DefaultRootObject` só vale para a raiz).
- O conjunto `AWSManagedRulesCommonRuleSet` bloquearia corpos > 8 KB; essa sub-regra (`SizeRestrictions_BODY`) está em
  *count* e o limite efetivo é a regra própria de 16 KB.
- A CSP do app inclui o bucket de documentos (`https://travel-docs-<conta>.s3[.us-east-1].amazonaws.com`) em
  `connect-src` e em `img-src` (pré-visualização de imagens por URL pré-assinada).
- Validação: `cfn-lint infra/*.yaml` (sem erros).
