# travel — contrato de implementação (fases 0 a 3)

Fonte única de verdade para os agentes que implementam o app de gestão de viagens na AWS.
Branch: `feat/aws-trip-manager`. Teto de custo: US$ 10/mês. Região: `us-east-1`.

## Layout do repositório e dono de cada pasta

| Caminho | Dono | Conteúdo |
| --- | --- | --- |
| `index.html`, `data/`, `brand/` (raiz) | cicd | Recap público existente. Só recebe suporte a `#trip=` (ver Recap). |
| `infra/*.yaml`, `infra/params/` | infra | Templates CloudFormation |
| `api/` (exceto `api/src/jobs/`) | api | Lambda da API, libs, testes, build, servidor de dev |
| `api/src/jobs/`, `api/test/jobs*.test.mjs` | jobs | Lambda de lembretes (agendada) |
| `web/index.html`, `web/css/app.css`, `web/js/core/`, `web/js/main.js`, `web/js/views/` | web-core | Shell, auth, API client, telas principais |
| `web/js/features/`, `web/css/features.css`, `web/sw.js`, `web/manifest.webmanifest`, `web/icons/` | web-features | Itinerário, documentos, despesas, checklists, lembretes, PWA |
| `.github/workflows/`, `scripts/deploy/`, `docs/aws/`, seção AWS do `README.md` | cicd | Pipeline, scripts e runbook |

Ninguém edita arquivo de outro dono. Se precisar de algo de outro dono, siga este contrato e anote no relatório final.

## Stack

- Front: HTML + ES modules sem build, sem framework, sem dependências npm. Navegação por hash (`#/trips/...`). PT-BR e EN-US.
- API: Node.js 22 (ESM, `.mjs`), arm64, 256 MB. Uma Lambda com router próprio. Dependência única em runtime: `aws-jwt-verify` (empacotada com esbuild). `@aws-sdk/*` vem do runtime (externo no bundle, devDependency para testes).
- Testes: `node --test` (sem jest).
- Dados: DynamoDB tabela única, sob demanda. Arquivos: S3 privado com URLs pré-assinadas.

## Variáveis de ambiente das Lambdas

`TABLE_NAME`, `DOCS_BUCKET`, `USER_POOL_ID`, `USER_POOL_CLIENT_ID`, `SES_FROM` (ex.: `travel@spoolnet.dev`), `APP_URL` (ex.: `https://travel.spoolnet.dev`), `AUTH_MODE` (`cognito` | `dev`), `DB_MODE` (`dynamo` | `memory`, `memory` só em dev/teste), `MAX_DOC_BYTES` (10485760), `MAX_USER_BYTES` (209715200).

## Borda: CloudFront + Lambda function URL (OAC)

- Comportamentos (máx. 5 no plano Free): default → bucket do site; `/api/*` → function URL (sem cache, `AllViewerExceptHostHeader`); `/recap/*` → bucket do site com política de cabeçalhos que permite script inline.
- A OAC assina a requisição e **sobrescreve `Authorization`**. Por isso o token vai em `X-Auth-Token: <idToken do Cognito>`.
- Lambda URL com OAC não aceita payload sem assinatura: **todo POST/PUT/PATCH/DELETE com corpo manda `x-amz-content-sha256: <sha256 hex do corpo>`**. O client da web calcula com `crypto.subtle`.
- Evento recebido pela Lambda: formato payload v2 (`rawPath`, `rawQueryString`, `requestContext.http.method`, `headers` em minúsculas, `body`, `isBase64Encoded`). O path chega com o prefixo `/api`.

## Autenticação

- Produção (`AUTH_MODE=cognito`): Cognito Essentials, login gerenciado (Hosted UI) com authorization code + PKCE, escopos `openid email profile`. A API valida o **ID token** (`tokenUse: "id"`, `clientId = USER_POOL_CLIENT_ID`) com `aws-jwt-verify`. Identidade = `{ sub, email, name }`.
- Dev (`AUTH_MODE=dev`): `X-Auth-Token: dev:<sub>:<email>:<nome>`; a API aceita sem verificar. Nunca habilitado em produção (o template fixa `cognito`).
- `web/config.json` (gerado no deploy; em dev servido pelo servidor de dev):
  ```json
  {"apiBase":"/api","auth":{"mode":"cognito","domain":"https://travel-xxxx.auth.us-east-1.amazoncognito.com","clientId":"...","redirectUri":"https://travel.spoolnet.dev/","logoutUri":"https://travel.spoolnet.dev/"}}
  ```
  Dev: `{"apiBase":"/api","auth":{"mode":"dev"}}`.

## Modelo de dados DynamoDB

Tabela com `PK`, `SK` (strings), `GSI1PK`/`GSI1SK`, `GSI2PK`/`GSI2SK`, atributo `ttl` (TTL). Itens < 4 KB.

| Entidade | PK | SK | GSI1PK / GSI1SK | GSI2PK / GSI2SK |
| --- | --- | --- | --- | --- |
| Perfil | `USER#<sub>` | `PROFILE` | — | — |
| Viagem | `TRIP#<id>` | `META` | — | — |
| Membro | `TRIP#<id>` | `MEMBER#<sub>` | `USER#<sub>` / `TRIP#<startDate>#<id>` | — |
| Trecho | `TRIP#<id>` | `LEG#<departAt>#<legId>` | — | `DAY#<YYYY-MM-DD de departAt>` / `TRIP#<id>#LEG#<legId>` |
| Passagem | `TRIP#<id>` | `TICKET#<legId>#<sub>` | `USER#<sub>` / `TICKET#<departAt>#<tripId>` | — |
| Estadia | `TRIP#<id>` | `STAY#<checkIn>#<stayId>` | — | `DAY#<checkIn>` / `TRIP#<id>#STAY#<stayId>` |
| Atividade | `TRIP#<id>` | `ACT#<date>#<actId>` | — | — |
| Despesa | `TRIP#<id>` | `EXP#<date>#<expId>` | — | — |
| Checklist | `TRIP#<id>` | `CHK#<chkId>` | — | — |
| Documento da viagem | `TRIP#<id>` | `DOC#<docId>` | — | `DAY#<expiresAt - 30 dias>` / `TRIP#<id>#DOC#<docId>` (se tiver validade) |
| Documento pessoal | `USER#<sub>` | `DOC#<docId>` | — | `DAY#<expiresAt - 30 dias>` / `USER#<sub>#DOC#<docId>` (se tiver validade) |
| Convite | `INVITE#<sha256(token)>` | `INVITE` | — | — |

Todo item guarda também `type` (`profile|trip|member|leg|ticket|stay|activity|expense|checklist|document|invite`) e os campos da entidade em camelCase. Mudar a data de um item muda o SK: a API apaga o antigo e grava o novo numa transação.

## Entidades (JSON da API)

Datas: `YYYY-MM-DD`. Data-hora local: `YYYY-MM-DDTHH:mm` (hora local do lugar), com fuso IANA opcional ao lado. IDs: 12 caracteres base32 minúsculos gerados no servidor. Valores monetários: número com até 2 casas + `currency` ISO 4217.

- **Profile** `{ sub, email, name, lang: "en"|"pt", currency, homeIata, reminders: { email: bool, legDays: [1,7], docDays: 30 }, storageBytes }`
- **Trip** `{ id, name, origin, startDate, endDate, currency, cover, status: "planning"|"booked"|"done", createdAt, updatedAt, createdBy }` — nas respostas inclui `role` do usuário que chamou.
- **Member** `{ sub, name, email, role: "owner"|"editor"|"viewer", joinedAt }`
- **Leg** `{ id, mode: "flight"|"train"|"bus"|"car"|"boat", from, to, departAt, arriveAt, fromTz, toTz, carrier, number, pnr, notes }` (`from`/`to`: IATA de 3 letras ou nome de cidade)
- **Ticket** `{ legId, sub, seat, cabin, baggage, price, currency, docId }`
- **Stay** `{ id, kind: "hotel"|"rental"|"friends"|"other", name, address, lat, lon, checkIn, checkOut, rooms: [{ name, members: [sub] }], price, currency, confirmation, notes }`
- **Activity** `{ id, date, time, title, place, link, notes }`
- **Expense** `{ id, date, title, category, amount, currency, paidBy: sub, split: [{ sub, amount }] }` (soma de `split` = `amount`, validado na API com tolerância de 0,01)
- **Checklist** `{ id, title, owner: sub|null, items: [{ id, text, done, doneBy }] }` (`owner` null = da viagem)
- **Document** `{ id, scope: "trip"|"user", tripId|null, ownerSub, kind: "passport"|"visa"|"insurance"|"booking"|"ticket"|"other", title, expiresAt|null, visibility: "private"|"trip", contentType, size, uploaded: bool, createdAt }`
- **Invite** (resposta de criação) `{ token, url, role, email|null, expiresAt }` — `url = APP_URL + "/#/invite/" + token`. TTL de 7 dias.

Limites de validação: textos curtos ≤ 120 caracteres, notas ≤ 1000, até 50 itens por checklist, até 20 membros por viagem, até 200 trechos por viagem.

## Rotas da API (prefixo `/api`)

Erros: `{ "error": { "code": "not_found", "message": "..." } }` com 400 `bad_request`, 401 `unauthorized`, 403 `forbidden`, 404 `not_found`, 409 `conflict`, 413 `too_large`, 429 `rate_limited`, 500 `internal`. Respostas JSON com `cache-control: no-store`.

Papéis: viewer lê; editor também cria/edita/apaga itens; owner também edita a viagem, convida, muda papéis, remove membros e apaga a viagem. Qualquer membro pode sair (`DELETE members/<seu sub>`), menos o último owner. Passagem: editor edita qualquer uma; viewer só a própria. Checklist com `owner`: só o dono ou editor+. Documento `private`: só `ownerSub` vê/baixa.

| Método e rota | Papel | Corpo → resposta |
| --- | --- | --- |
| `GET /health` | público | → `{ ok: true, version }` |
| `GET /me` | logado | → Profile (cria no primeiro acesso a partir do token) |
| `PUT /me` | logado | `{ name, lang, currency, homeIata, reminders }` → Profile |
| `GET /me/upcoming` | logado | → `{ tickets: [{ trip, leg, ticket }], stays: [{ trip, stay }] }` próximos 30 dias |
| `GET /me/export` | logado | → JSON com perfil, viagens em que é membro (bundle completo) e documentos pessoais (metadados) |
| `DELETE /me` | logado | → 204. Sai de todas as viagens (apaga as em que é único membro, com arquivos), apaga documentos pessoais e perfil, e o usuário no Cognito (`AdminDeleteUser`) |
| `GET /me/documents` | logado | → `[Document]` pessoais |
| `POST /me/documents` | logado | `{ kind, title, expiresAt, contentType, size }` → `{ document, upload: { url, method: "PUT", headers } }` |
| `GET /me/documents/{docId}/download` | dono | → `{ url }` (5 min) |
| `PUT /me/documents/{docId}` | dono | `{ title, kind, expiresAt, uploaded }` → Document |
| `DELETE /me/documents/{docId}` | dono | → 204 |
| `GET /trips` | logado | → `[Trip]` (com `role`), `startDate` desc |
| `POST /trips` | logado | `{ name, origin, startDate, endDate, currency, cover, status }` → Trip (quem cria vira owner) |
| `GET /trips/{id}` | viewer | → `{ trip, members, legs, tickets, stays, activities, expenses, checklists, documents }` (listas ordenadas por data) |
| `PUT /trips/{id}` | owner | campos de Trip → Trip |
| `DELETE /trips/{id}` | owner | → 204 (apaga itens e arquivos) |
| `POST /trips/{id}/invites` | owner | `{ role, email? }` → Invite (envia e-mail pelo SES se `email`) |
| `GET /invites/{token}` | logado | → `{ tripName, role, invitedBy }` |
| `POST /invites/{token}/accept` | logado | → `{ tripId }` (idempotente; apaga o convite) |
| `PUT /trips/{id}/members/{sub}` | owner | `{ role }` → Member |
| `DELETE /trips/{id}/members/{sub}` | owner ou o próprio | → 204 |
| `POST /trips/{id}/{legs\|stays\|activities\|expenses\|checklists}` | editor | entidade sem `id` → entidade |
| `PUT /trips/{id}/{legs\|stays\|activities\|expenses\|checklists}/{itemId}` | editor (checklist: ver acima) | entidade → entidade |
| `DELETE /trips/{id}/{legs\|stays\|activities\|expenses\|checklists}/{itemId}` | editor | → 204 (apagar trecho apaga suas passagens) |
| `PUT /trips/{id}/tickets/{legId}/{sub}` | editor ou o próprio `sub` | Ticket → Ticket |
| `DELETE /trips/{id}/tickets/{legId}/{sub}` | editor ou o próprio | → 204 |
| `POST /trips/{id}/documents` | editor | `{ kind, title, expiresAt, visibility, contentType, size }` → `{ document, upload }` |
| `PUT /trips/{id}/documents/{docId}` | dono do doc ou owner | `{ title, kind, expiresAt, visibility, uploaded }` → Document |
| `GET /trips/{id}/documents/{docId}/download` | conforme visibilidade | → `{ url }` |
| `DELETE /trips/{id}/documents/{docId}` | dono do doc ou owner | → 204 |

Upload: o navegador faz `PUT` direto na URL pré-assinada com `Content-Type` igual ao declarado e depois chama `PUT .../documents/{docId}` com `{ uploaded: true }`. Tipos aceitos: `application/pdf`, `image/jpeg`, `image/png`, `image/webp`. Tamanho ≤ `MAX_DOC_BYTES`; soma por usuário ≤ `MAX_USER_BYTES` (`storageBytes` no perfil). Chave S3: `trips/<tripId>/<docId>` ou `users/<sub>/<docId>`. CORS do bucket de documentos permite `PUT`/`GET` vindos de `APP_URL`.

## Lembretes (jobs)

Lambda `reminders`, disparada por regra do EventBridge todo dia às 12:00 UTC (09:00 em São Paulo). Para cada `d` em `{1, 7}` consulta `GSI2PK = DAY#<hoje + d>` (trechos e estadias); para documentos consulta `GSI2PK = DAY#<hoje>` (que já é a validade menos 30 dias). Carrega membros da viagem e perfis, respeita `reminders.email`, `legDays`, e manda um e-mail por usuário por dia via SES (`SendEmail`, texto + HTML simples, PT ou EN conforme `lang`). Idempotência: grava `REMINDER#<YYYY-MM-DD>#<sub>` com `ttl` de 3 dias em `PK = USER#<sub>` e pula se já existir.

## Build e artefatos

`cd api && npm ci && npm test && npm run build` gera:
- `api/dist/api.zip` (entry `src/handler.mjs` → `index.mjs`, export `handler`)
- `api/dist/reminders.zip` (entry `src/jobs/reminders.mjs` → `index.mjs`, export `handler`)

Deploy sobe os zips para `s3://<ArtifactsBucket>/api/<git-sha>.zip` e `.../reminders/<git-sha>.zip`; as stacks recebem `ArtifactsBucket`, `ApiCodeKey`, `RemindersCodeKey`.

Servidor de dev: `node api/dev/server.mjs` (porta 8787) serve `web/` em `/`, o recap da raiz em `/recap/`, `config.json` de dev, e a API em `/api` com `AUTH_MODE=dev` e `DB_MODE=memory`; URLs de upload apontam para `/dev-upload/<key>` no mesmo servidor.

## Stacks CloudFormation (YAML)

| Stack / arquivo | Principais recursos | Saídas (exports com prefixo `travel-`) |
| --- | --- | --- |
| `bootstrap.yaml` | GitHub OIDC provider (parâmetro para reaproveitar existente), role de deploy (sub `repo:strovertz/travel-recap:ref:refs/heads/main` e environment `prod`), bucket de artefatos | `travel-ArtifactsBucket`, `travel-DeployRoleArn` |
| `budget.yaml` | Budget mensal US$ 10 com alertas 50/80/100% e previsão 100%, SNS por e-mail, budget action que anexa deny à role de deploy em 100% | — |
| `data.yaml` | Tabela (PITR, TTL, `OnDemandThroughput` máx.), bucket de documentos (privado, SSE-S3, versionado, ciclo de vida, CORS) | `travel-TableName`, `travel-TableArn`, `travel-DocsBucket`, `travel-DocsBucketArn` |
| `auth.yaml` | User pool Essentials, domínio de login, client público com PKCE, Google opcional por parâmetro | `travel-UserPoolId`, `travel-UserPoolArn`, `travel-UserPoolClientId`, `travel-AuthDomain` |
| `api.yaml` | Lambda API (function URL `AWS_IAM`, concorrência reservada 10), Lambda reminders + regra EventBridge, roles, log groups 7 dias, identidade SES (parâmetro), permissões | `travel-FunctionUrlDomain`, `travel-ApiFunctionArn` |
| `edge.yaml` | Bucket do site, OAC S3 e OAC Lambda, certificado ACM (validação DNS externa), web ACL WAF (5 regras), políticas de cabeçalho, distribuição | `travel-DistributionId`, `travel-DistributionDomain`, `travel-SiteBucket` |

Todas com tags `app=travel`, `cost-center=personal`. Dados com `DeletionPolicy: Retain` e `UpdateReplacePolicy: Retain`.

## Recap

O app monta `GRU > LIS > MAD`-style a partir dos trechos (ordem por `departAt`, emendando `from`/`to`) e abre `/recap/#trip=<base64url(JSON {name, year, route})>`. O `index.html` da raiz, ao ver esse hash, carrega a viagem como rascunho na tela (sem salvar automaticamente) e mostra o mapa.

## API JS do front (web-core expõe, web-features consome)

```js
// web/js/core/dom.js
export function h(tag, attrs = {}, ...children) // attrs: class, on* (funções), dataset, style (obj), outros como atributo; children: string|Node|array|null
export function $(sel, root = document)
export function clear(el)

// web/js/core/api.js
export class ApiError extends Error { status; code }
export async function api(method, path, body)       // path relativo a /api, ex.: '/trips'; retorna JSON ou null (204)
export async function uploadFile(upload, file)       // PUT na URL pré-assinada; usa upload.headers

// web/js/core/store.js
export async function me({ refresh } = {})          // Profile
export async function getTrip(id, { refresh } = {}) // bundle de GET /trips/{id}; cache em memória + localStorage para offline
export function invalidate(id)
export function onChange(fn)                         // chamado após qualquer mutação via api()

// web/js/core/i18n.js
export function t(key, vars)                         // interpola {name}
export function addStrings({ en: {...}, pt: {...} })
export function lang()                               // 'en' | 'pt'
export function fmtDate(iso, opts)                   // aceita YYYY-MM-DD ou YYYY-MM-DDTHH:mm
export function fmtMoney(amount, currency)

// web/js/core/ui.js
export function toast(msg, kind = 'info')            // 'info'|'ok'|'error'
export function openForm({ title, fields, submitLabel, values }) // Promise<obj|null>; field: { name, label, type: text|textarea|number|date|datetime-local|select|checkbox|file|members, options:[{value,label}], required, min, max, step, hint }
export function confirmDialog(message)               // Promise<boolean>
export function emptyState(text, actionLabel, onAction) // Node

// web/js/core/router.js
export function registerTripTab({ id, label: { en, pt }, order, render })  // render(container, ctx) — ctx = { trip, bundle, me, role, canEdit, refresh }
export function registerSettingsSection({ id, label: { en, pt }, order, render }) // render(container, { me, refresh })
export function navigate(hash)
```

Abas principais (web-core): `overview` (10), `legs` (20), `tickets` (30), `stays` (40), `members` (80), `recap` (90). Abas de features: `itinerary` (15), `expenses` (50), `documents` (60), `checklists` (70). Página `#/documents` (documentos pessoais) e seção de lembretes em `#/settings` são do web-features (rota registrada via `registerRoute(pattern, render)` também exportado pelo router: `registerRoute('#/documents', render)`).

`web/js/main.js` (web-core) importa `./features/index.js` (web-features) antes de iniciar o router. `web/index.html` (web-core) inclui `css/features.css` e `<link rel="manifest" href="manifest.webmanifest">`.

Visual: mesmo brand do recap — Space Grotesk + Inter, verde `#00a862` (claro) / `#2fd68b` (escuro), fundo noturno `#07130d`, tema claro/escuro com `prefers-color-scheme` e botão; mobile-first (testar em 360×800).
