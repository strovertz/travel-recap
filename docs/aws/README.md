# travel na AWS: runbook

App de gestão de viagens em grupo (`https://travel.spoolnet.dev`) + recap público (`/recap/`), 100% serverless em `us-east-1`, com teto de custo de **US$ 10/mês**. A especificação completa está em [`CONTRACT.md`](../../CONTRACT.md); a estimativa de custo em [`cost.md`](cost.md).

```
navegador ──► CloudFront (plano flat-rate Free, WAF, certificado ACM)
               ├─ /*        → S3 travel-site (web/ = app de gestão)
               ├─ /recap/*  → S3 travel-site (index.html da raiz = recap público)
               └─ /api/*    → Lambda function URL (OAC, AWS_IAM) ─► DynamoDB (tabela única)
                                                                  ├► S3 documentos (URLs pré-assinadas)
                                                                  ├► Cognito (login gerenciado, PKCE)
                                                                  └► SES (convites)
EventBridge (12:00 UTC) ─► Lambda reminders ─► SES (lembretes)
```

| Stack | Template | Como é implantada |
| --- | --- | --- |
| `travel-bootstrap` | `infra/bootstrap.yaml` | manual, uma vez (`scripts/deploy/bootstrap.sh`) |
| `travel-budget` | `infra/budget.yaml` | manual, uma vez (`scripts/deploy/bootstrap.sh`) |
| `travel-data` | `infra/data.yaml` | GitHub Actions (`deploy.yml`) |
| `travel-auth` | `infra/auth.yaml` | GitHub Actions |
| `travel-api` | `infra/api.yaml` | GitHub Actions |
| `travel-edge` | `infra/edge.yaml` | GitHub Actions |

A role de deploy do GitHub **não consegue** alterar `travel-bootstrap` nem `travel-budget` (deny explícito), e o budget anexa um deny à role quando o gasto real passa de US$ 10.

## 1. Pré-requisitos

- **Conta AWS no plano pago (Paid plan).** Contas no plano gratuito (Free Tier com créditos) não podem assinar os planos flat-rate do CloudFront. O plano flat-rate **Free** do CloudFront custa US$ 0/mês e inclui 1 M de requisições e 100 GB por mês, WAF com até 5 regras e sem cobrança de excedente.
- Usuário/role de administrador para o bootstrap (só na primeira vez), com AWS CLI v2 configurado, `jq` e `bash`.
- Acesso ao DNS de `spoolnet.dev` (CNAMEs de validação ACM, DKIM do SES e o apontamento de `travel.spoolnet.dev`).
- Node.js 22 para desenvolvimento local.
- No GitHub (`Settings > Environments`): environment **`prod`**, de preferência com *required reviewers* e restrito à branch `main`. Variáveis do environment:

  | Nome | Tipo | Obrigatório | Valor |
  | --- | --- | --- | --- |
  | `AWS_DEPLOY_ROLE_ARN` | variable | sim | saída `travel-DeployRoleArn` do bootstrap |
  | `ARTIFACTS_BUCKET` | variable | não | se vazio, lido do export `travel-ArtifactsBucket` |
  | `DOMAIN` | variable | não | padrão `travel.spoolnet.dev` |
  | `SES_FROM` | variable | não | padrão `travel@spoolnet.dev` |
  | `GOOGLE_CLIENT_ID` | variable | não | habilita login com Google no Cognito |
  | `GOOGLE_CLIENT_SECRET` | secret | não | par do anterior |
  | `COGNITO_DOMAIN_PREFIX` | variable | sim, se `prod.json` mantiver o valor de exemplo | prefixo único do domínio de login Cognito |

- `infra/params/prod.json` (formato `{"travel-<stack>": {"template": ..., "parameters": {...}}}`, ver [`infra/README.md`](../../infra/README.md)): parâmetros fixos de cada stack. O `scripts/deploy/deploy-stack.sh` lê `parameters` da stack, aplica por cima os `Chave=Valor` da linha de comando e envia só os parâmetros que o template declara. Valores de exemplo (`ALERT_EMAIL`, `COGNITO_DOMAIN_PREFIX`, `ARTIFACTS_BUCKET`, `api/GIT_SHA.zip`) fazem o script parar: o workflow sobrescreve bucket e chaves de código; `DomainPrefix` vem de `COGNITO_DOMAIN_PREFIX` (ou edite o arquivo) e `AlertEmail` de `bootstrap.sh --budget-email`.
- Nomes fixos: stacks `travel-bootstrap|budget|data|auth|api|edge`, buckets `travel-artifacts-<conta>`, `travel-docs-<conta>`, `travel-site-<conta>` (recap em `recap/` do bucket do site), tabela `travel-main`, role `travel-deploy`.
- A role `travel-deploy` precisa de `ssm:GetParameter`/`ssm:PutParameter` em `arn:aws:ssm:us-east-1:<conta>:parameter/travel/*` para o rollback automático (versão boa da API guardada no SSM).

## 2. Primeiro deploy, passo a passo

1. **Bootstrap e budget** (com credenciais de administrador, na raiz do repositório):
   ```bash
   scripts/deploy/bootstrap.sh --budget-email voce@exemplo.com            # --set-gh-vars grava as variáveis com o gh CLI
   ```
   Se a conta já tiver o provider OIDC do GitHub, o script o reaproveita (ou passe `--oidc-provider-arn`). Confirme a assinatura do SNS no e-mail recebido. Anote `AWS_DEPLOY_ROLE_ARN` e cadastre no environment `prod`.
2. **SSM da última versão boa:** nada a fazer; o primeiro deploy com smoke test verde grava `/travel/last-good-api-key` e `/travel/last-good-reminders-key`.
3. **Primeiro deploy** pelo GitHub: `Actions > deploy > Run workflow` (ou merge em `main`). As stacks sobem na ordem `data → auth → api → edge`.
4. **Validação do certificado (durante o deploy da `travel-edge`).** O CloudFormation fica esperando a validação DNS do ACM. Pegue o CNAME em `CloudFormation > travel-edge > Events` (ou `ACM > certificado de travel.spoolnet.dev`) e crie-o no DNS de `spoolnet.dev`. A validação costuma levar minutos; o waiter do script espera até 60 min e o job até 90. Se estourar, rode o workflow de novo depois de validar.
5. **Apontar o domínio:** crie `travel.spoolnet.dev CNAME <DistributionDomain>` (export `travel-DistributionDomain`, algo como `dxxxx.cloudfront.net`). Proxy/CDN do provedor DNS desligado.
6. **Cognito:** o domínio de login gerenciado é `https://<DomainPrefix>.auth.us-east-1.amazoncognito.com` (export `travel-AuthDomain`), sem DNS próprio. As URLs de callback/logout são `https://travel.spoolnet.dev/`. Para Google, cadastre em `console.cloud.google.com` o redirect `https://<DomainPrefix>.auth.us-east-1.amazoncognito.com/oauth2/idpresponse` e preencha `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`.
7. **SES:** a stack `travel-api` cria a identidade de domínio `spoolnet.dev` e expõe os 3 CNAMEs DKIM na saída `SesDkimRecords` (`aws cloudformation describe-stacks --stack-name travel-api --query "Stacks[0].Outputs"`). Crie-os no DNS e espere o status *Verified* no console do SES.
   - Contas novas ficam no **sandbox do SES**: só enviam para endereços verificados, com limite de 200 e-mails/dia. Para convites e lembretes a qualquer pessoa, peça a saída do sandbox em `SES > Account dashboard > Request production access` (uso transacional, volume baixo, descreva opt-out pelos lembretes no perfil). Enquanto isso, verifique os e-mails dos testadores.
   - Recomendado: registro DMARC (`_dmarc.spoolnet.dev TXT "v=DMARC1; p=none"`).
8. **Assinar o plano Free do CloudFront:** `CloudFront > Distributions > (travel) > Pricing plan > Free > Subscribe`. A distribuição já é compatível (até 5 comportamentos, WAF com 5 regras, cabeçalhos de segurança via CloudFront Functions). Depois de assinar, dá para passar a fazer isso pelo template com `SubscribeFreePlan=true` em `infra/params/prod.json`.
9. **Conferir:** `curl -fsS https://travel.spoolnet.dev/api/health` → `{"ok":true,...}`; abrir o app, entrar, criar uma viagem, subir um documento, abrir o recap.

> Lambda: a API usa concorrência reservada 10 (`ApiReservedConcurrency`). Contas novas às vezes têm cota total de concorrência de 10, e a AWS exige 10 não reservadas. Se o deploy da `travel-api` falhar por isso, peça aumento da cota *Concurrent executions* (Service Quotas) ou reduza `ApiReservedConcurrency` em `prod.json`.

## 3. Operação do dia a dia

- **Deploy:** merge em `main` (ou `Run workflow`). O workflow: build e testes da API → zips em `s3://<ArtifactsBucket>/api/<sha>.zip` e `reminders/<sha>.zip` → stacks via change set (mostra o resumo, executa só se houver mudança e bloqueia substituição de recursos da `travel-data`) → `config.json` gerado dos exports → site em `S3` com cache por tipo → invalidação de `/index.html /config.json /sw.js /recap/index.html` (e `/`, `/recap/`, manifesto) → smoke test em `/api/health` → grava a versão boa no SSM.
- **Só o site:** `Run workflow` com *Pular as stacks*.
- **Cache:** `index.html`, `config.json`, `sw.js`, `manifest.webmanifest` e `recap/index.html` com `no-cache`; JS/CSS 5 min; dados do recap 1 dia; ícones, imagens e fontes 30 dias.
- **Logs:** CloudWatch Logs, grupos `/aws/lambda/travel-*`, retenção de 7 dias. `aws logs tail /aws/lambda/<função> --follow --since 1h`.
- **Métricas:** CloudFront (requisições, erros 4xx/5xx), WAF (bloqueios por regra e rate limit de `/api/*`), Lambda (erros, throttles).
- **CI em PR:** `ci.yml` roda testes/build da API, `cfn-lint`, `checkov` (exceções justificadas em [`.checkov.yaml`](../../.checkov.yaml)), `shellcheck`, `gitleaks` e checagem de sintaxe do front.
- **Pré-visualizar mudança de stack sem aplicar:** `DRY_RUN=true scripts/deploy/deploy-stack.sh travel-api infra/api.yaml ArtifactsBucket=... ApiCodeKey=... RemindersCodeKey=...` (o change set fica para inspeção no console).

## 4. Guardrails de custo

| Guardrail | Onde | Efeito |
| --- | --- | --- |
| Budget mensal US$ 10 com alertas 50%, 80%, 100% (real) e 100% (previsto) | `travel-budget` | e-mail via SNS |
| Budget action em 100% do real | `travel-budget` | anexa deny à role de deploy: nenhum deploy novo até revisão |
| CloudFront flat-rate Free | console / `SubscribeFreePlan` | sem cobrança de excedente de requisições ou transferência |
| WAF: rate limit por IP em `/api/*` (`ApiRateLimit`, padrão 300/5 min) + regras gerenciadas | `travel-edge` | barra abuso antes da Lambda |
| Concorrência reservada da API = 10, reminders = 1 | `travel-api` | limita custo de um pico ou laço |
| DynamoDB sob demanda com `OnDemandThroughput` máximo | `travel-data` | teto de RRU/WRU por segundo |
| Documentos: 10 MB por arquivo, 200 MB por usuário; ciclo de vida para versões antigas | API + `travel-data` | limita armazenamento |
| Logs com retenção de 7 dias | `travel-api` | sem acúmulo |
| Sem NAT, VPC, KMS CMK, RDS ou recursos por hora | todas | nada cobra parado |
| Artefatos versionados por SHA | bucket de artefatos | zips são pequenos (≈ centenas de KB) |

## 5. Rollback

- **Falha durante o deploy de uma stack:** o CloudFormation faz o rollback automático do update; o job falha e mostra os eventos com erro. Corrija e faça novo deploy. Se uma *criação* falhou (`ROLLBACK_COMPLETE`), o script apaga e recria na próxima execução (a role de deploy precisa de `cloudformation:DeleteStack`; senão apague à mão).
- **Deploy concluído mas a API não responde (smoke test falhou):** o workflow reimplanta automaticamente a `travel-api` com o `ApiCodeKey` guardado em `/travel/last-good-api-key` (SSM) e marca o job como falho. (`aws cloudformation rollback-stack` não serve para updates já concluídos.)
- **Voltar manualmente para uma versão anterior da API:**
  ```bash
  B=$(aws cloudformation list-exports --query "Exports[?Name=='travel-ArtifactsBucket'].Value|[0]" --output text)
  aws s3 ls "s3://$B/api/"                                 # versões disponíveis (por SHA)
  scripts/deploy/deploy-stack.sh travel-api infra/api.yaml \
    ArtifactsBucket=$B ApiCodeKey=api/<sha>.zip RemindersCodeKey=reminders/<sha>.zip
  ```
- **Site:** `git revert` + merge em `main` (o site é reconstruído do repositório a cada deploy).
- **Dados:** DynamoDB com PITR (35 dias): restaurar para uma tabela nova (`aws dynamodb restore-table-to-point-in-time`) e copiar o que for preciso. Documentos: bucket versionado; restaure a versão anterior do objeto.

## 6. Teardown

Ordem inversa. Tabela e bucket de documentos têm `DeletionPolicy: Retain` e **sobrevivem** à exclusão das stacks.

```bash
S=$(aws cloudformation list-exports --query "Exports[?Name=='travel-SiteBucket'].Value|[0]" --output text)
# Se a distribuição estiver no plano Free, cancele a assinatura no console antes.
aws s3 rm "s3://$S" --recursive
for s in travel-edge travel-api travel-auth travel-data; do
  aws cloudformation delete-stack --stack-name "$s" && aws cloudformation wait stack-delete-complete --stack-name "$s"
done
# Opcional, apaga dados de verdade (irreversível):
#   aws dynamodb delete-table --table-name travel-main
#   esvaziar (todas as versões) e apagar o bucket de documentos
# Por último, com credenciais de admin: esvaziar o bucket de artefatos e apagar travel-budget e travel-bootstrap.
aws ssm delete-parameter --name /travel/last-good-api-key
aws ssm delete-parameter --name /travel/last-good-reminders-key
```
Remova os CNAMEs (`travel`, validação ACM, DKIM) do DNS.

## 7. Desenvolvimento local

```bash
scripts/deploy/local-dev.sh            # http://localhost:8787 (app), /recap/ (recap), /api (API)
scripts/deploy/local-dev.sh --no-seed  # sem dados de exemplo
```
O servidor de dev (`api/dev/server.mjs`) usa `AUTH_MODE=dev` (token `dev:<sub>:<email>:<nome>`), `DB_MODE=memory` e uploads em `/dev-upload/<key>`; nada toca a AWS.

Testes e build: `cd api && npm ci && npm test && npm run build`. Scripts: `shellcheck scripts/deploy/*.sh`. Templates: `cfn-lint infra/*.yaml` e `checkov --config-file .checkov.yaml -d infra`.

Recap com uma viagem do app: `/recap/#trip=<base64url de {"name","year","route"}>` abre a rota como rascunho (não salva até clicar em *Traçar rota*).
