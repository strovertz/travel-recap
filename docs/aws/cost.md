# travel na AWS: custo estimado

Teto: **US$ 10/mês** (budget com alertas e deny no deploy, ver [runbook](README.md#4-guardrails-de-custo)). Região `us-east-1`, preços públicos sob demanda vigentes na data da estimativa (confira em aws.amazon.com/pricing), sem impostos.

## Resumo

| Cenário | Uso mensal | Custo estimado |
| --- | --- | --- |
| **pessoal** | 1–2 pessoas, 2 viagens ativas, ~200 MB de documentos | **≈ US$ 0,02** |
| **grupo** | ~10 pessoas, 5 viagens ativas, ~1 GB de documentos | **≈ US$ 0,15** |
| **pico** | ~50 pessoas, uso intenso, ~10 GB de documentos | **≈ US$ 1,52** |

Mesmo o pico fica abaixo de 20% do teto. O que mais pesa é DynamoDB sob demanda, armazenamento/requisições S3 e e-mails do SES; o resto cai em cotas gratuitas permanentes ou no plano flat-rate Free do CloudFront.

## Detalhe por serviço (US$)

| Serviço | Preço usado | pessoal | grupo | pico |
| --- | --- | --- | --- | --- |
| DynamoDB leituras | US$ 0,125 / milhão de RRU | 30 mil → 0,004 | 300 mil → 0,038 | 3,5 M → 0,438 |
| DynamoDB escritas | US$ 0,625 / milhão de WRU | 6 mil → 0,004 | 60 mil → 0,038 | 700 mil → 0,438 |
| DynamoDB armazenamento + PITR | 25 GB grátis; PITR US$ 0,20/GB | ≈ 0 | 0,001 | 0,010 |
| S3 armazenamento (docs + versões antigas) | US$ 0,023/GB | 0,2 GB → 0,005 | 1 GB → 0,023 | 12 GB → 0,276 |
| S3 requisições | PUT US$ 0,005/mil; GET US$ 0,0004/mil | 0,002 | 0,016 | 0,160 |
| SES (convites + lembretes) | US$ 0,10 / mil e-mails | 50 → 0,005 | 350 → 0,035 | 2.000 → 0,200 |
| Lambda (API + reminders) | 1 M req. e 400 mil GB-s grátis/mês | 0 | 0 | 0 |
| CloudFront + WAF + certificado ACM | plano flat-rate Free | 0 | 0 | 0 |
| Cognito Essentials | 10 mil MAU grátis | 0 | 0 | 0 |
| CloudWatch Logs (7 dias) | 5 GB de ingestão grátis | 0 | 0 | 0 |
| EventBridge (regra agendada), SSM Parameter Store padrão, Budgets (2 budgets) | grátis | 0 | 0 | 0 |
| **Total** | | **≈ 0,02** | **≈ 0,15** | **≈ 1,52** |

## Premissas

- **Requisições da API:** pessoal ~3 mil/mês, grupo ~30 mil, pico ~350 mil. Cada abertura de viagem é uma `Query` na partição `TRIP#<id>` (itens < 4 KB, 1 RRU por item lido de forma consistente eventual arredondada para cima); cada escrita de item custa 1–2 WRU (2 quando muda a data e o SK, em transação).
- **Lambda:** 256 MB, arm64, ~100–200 ms por requisição: mesmo o pico (~350 mil req., ~18 mil GB-s) fica dentro da cota gratuita permanente.
- **CloudFront:** distribuição assinada no plano flat-rate **Free** (US$ 0/mês, 1 M de requisições e 100 GB/mês, WAF com até 5 regras, sem cobrança de excedente). O site é pequeno (~2 MB com o recap) e o service worker reduz requisições repetidas. Exige conta no plano pago da AWS.
- **Documentos:** baixados direto do S3 por URL pré-assinada; a transferência de saída fica dentro dos 100 GB/mês gratuitos da AWS. Versões antigas expiram em 30 dias (ciclo de vida).
- **SES:** um e-mail por usuário por dia no máximo (lembretes) + convites. Ignoramos a cota gratuita de 12 meses do SES para não depender dela.
- **Deploys:** zips de algumas centenas de KB por commit no bucket de artefatos; custo desprezível (< US$ 0,01 mesmo com deploy diário).

## O que ficou de fora e por quê

| Item | Motivo |
| --- | --- |
| Domínio `spoolnet.dev` e DNS | já existe e é pago fora da AWS; Route 53 não é usado |
| Créditos/cotas do Free Tier de 12 meses ou créditos de conta nova | expiram; a estimativa vale para conta madura |
| Créditos de S3 (5 GB) incluídos no plano Free do CloudFront | abateriam parte do S3, mas preferimos estimar sem eles |
| Planos pagos do CloudFront (Pro etc.) | não são necessários; o Free cobre o volume com folga |
| KMS CMK, VPC/NAT, logs de acesso S3/CloudFront, logging do WAF | não usados de propósito (custo fixo; ver `.checkov.yaml`) |
| Suporte AWS pago | opcional, fora do app |
| Tráfego de ataque | barrado pelo WAF (rate limit) e pelo plano flat-rate sem excedente; Lambda tem concorrência reservada |
| Impostos (IOF, ISS etc.) | dependem do meio de pagamento |

Revise esta tabela se o uso mudar de patamar: acima de ~1 M de requisições/mês no CloudFront ou ~50 GB de documentos, o custo deixa de ser desprezível (e o plano Free do CloudFront passa a reduzir desempenho em vez de cobrar).
