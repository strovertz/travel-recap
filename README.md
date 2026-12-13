<div align="center">

<img src="brand/logo-light.svg" alt="travel.spoolnet.dev" width="420">

# travel-recap

**Seu ano (e sua vida) de viagens num mapa só.**
Digite a rota, veja os arcos se desenhando no mapa-múndi e exporte o recap pra postar.

![HTML](https://img.shields.io/badge/HTML-single%20file-0b0b10?style=flat-square)
![d3](https://img.shields.io/badge/d3-7.9-00a862?style=flat-square)
![Build](https://img.shields.io/badge/build-nenhum-0b0b10?style=flat-square)
![Aeroportos](https://img.shields.io/badge/aeroportos-5.336-00a862?style=flat-square)

<img src="docs/hero.png" alt="Recap do ano com quatro viagens traçadas num mapa-múndi de pontos" width="100%">

</div>

---

## O que ele faz

```
GRU > LIS > MAD > BCN > CDG > AMS > GRU
```

Você escreve isso, ele devolve:

- **Rotas em arco** pelo caminho de grande círculo, animadas trecho a trecho; ida e volta ficam em lados opostos, e trechos repetidos se empilham
- **Mapa de pontos** com os países visitados acesos
- **Números da viagem:** km, trechos, cidades, países, continentes, horas de voo, "% da volta ao mundo" e "% do caminho até a Lua"
- **Destaques:** trecho mais longo e mais curto, pontos mais ao norte e ao sul
- **Recap do ano:** junta todas as viagens do ano num mapa só
- **Lifetime recap:** todas as viagens de todos os anos, com um resumo *ano a ano* (km, viagens e países por ano; clique num ano para abrir o recap dele)
- **Wrapped** em telas estilo stories, com imagem 1080×1920 pra postar
- **25 conquistas** com progresso, calculadas pra viagem, o ano ou a vida toda
- **Vídeo do Wrapped** em MP4 1080×1920, gerado no navegador (WebCodecs), sem servidor
- **Exportar PNG** 1080×1350, no formato de post
- **Viagens salvas** na conta Claude (quando aberto no claude.ai) ou no navegador, com **backup em .json** pra levar de um aparelho pro outro
- **Modo claro e escuro**, com a escolha lembrada
- **Inglês e português**: o site abre em inglês (EN-US), com um seletor PT-BR no topo; a escolha fica salva. Números e nomes de países seguem o idioma

<table>
<tr>
<td width="62%"><img src="docs/viagem.png" alt="Uma viagem no modo claro"></td>
<td width="38%"><img src="docs/mobile.png" alt="O app no celular, modo escuro"></td>
</tr>
<tr>
<td align="center"><sub>Uma viagem, modo claro</sub></td>
<td align="center"><sub>No celular, modo escuro</sub></td>
</tr>
</table>

## O card exportado

<img src="docs/card-ano.png" alt="Card PNG do recap do ano" width="420" align="right">

O botão **Exportar PNG** gera esta imagem, na proporção 4:5 do feed do Instagram.

No recap do ano e no lifetime, o card mostra:
- o mapa com todas as rotas
- os km do ano numa faixa verde
- número de viagens, países, continentes e horas de voo
- a lista de países visitados

O card segue o tema da tela: no modo claro sai claro, no escuro sai escuro.

<br clear="right">

## Peso

| | Antes | Depois (gzip) |
|---|---|---|
| Mapa (`world.js`) | 230 KB | 67 KB: simplificado com `topojson-simplify`, países pequenos (ilhas) preservados inteiros |
| Aeroportos (`airports.js`) | 146 KB | 132 KB: coordenadas com 2 casas (~1 km) e nomes abreviados, todos os 5.336 mantidos |
| Bibliotecas | 99 KB (d3 completo + topojson) | 22 KB (só d3-geo, d3-array e topojson-client) |
| **Total** | **~510 KB** | **~255 KB** |

O `mp4-muxer` só é baixado quando você gera um vídeo.

## Wrapped

No recap do ano ou no lifetime, o botão **Wrapped** abre uma sequência de telas, como os stories: quantas viagens e voos, km, tempo no ar, países, seu aeroporto casa, o voo mais longo, o lugar mais longe de casa e as conquistas desbloqueadas. Navegue com as setas do teclado, os botões ou deslizando. A última tela gera a imagem vertical pronta pra postar.

<table>
<tr>
<td width="62%"><img src="docs/wrapped.png" alt="Tela do Wrapped com os km voados"></td>
<td width="38%"><img src="docs/story.png" alt="Imagem do Wrapped em formato de story"></td>
</tr>
</table>

## Conquistas

São 25, em seis grupos. Cada uma mostra o progresso até ser desbloqueada.

| Grupo | Conquistas |
|---|---|
| Distância | Decolagem · Mil quilômetros · Volta ao mundo (40.075 km) · Duas voltas · Rumo à Lua (384.400 km) |
| Voos | Ultra longo (+12.000 km) · Pulinho (−500 km) · Frequent flyer (20 trechos) · Maratona aérea (50) · Aeroporto casa (10 passagens) |
| Países | Carimbo no passaporte (2) · Colecionador (10) · Cidadão do mundo (25) · Explorador (50) |
| Continentes | Dois · Quatro · Todos os 6 habitados |
| Geografia | Linha do Equador · Linha de data · Greenwich · Círculo polar · Fim do mundo (ao sul de 50°S) · Norte extremo (ao norte de 60°N) |
| Viagens | Viajante em série (5 viagens) · Jet lag (8 fusos entre duas paradas) |

As travessias (Equador, linha de data, Greenwich e círculo polar) são medidas sobre o caminho real de grande círculo, então um GRU → HND que passa pelo Ártico conta.

**Compartilhar conquistas:** toque numa conquista desbloqueada para gerar um story só dela (selo, nome, descrição e a sua marca), ou use **Compartilhar conquistas** para o quadro com as 25. Os dois saem em 1080×1920, com botões de compartilhar, WhatsApp, Instagram e salvar. O quadro também está na tela de conquistas do Wrapped.

<p><img src="docs/conquistas-quadro.png" alt="Quadro de conquistas" width="260"> <img src="docs/conquista-unica.png" alt="Story de uma conquista" width="260"></p>

<img src="docs/conquistas.png" alt="Grade das 25 conquistas" width="100%">

## Como escrever a rota

| Você digita | O que acontece |
|---|---|
| `GRU > LIS > MAD` | Códigos IATA, separados por `>` |
| `São Paulo > Lisboa > Paris` | Nomes de cidades, em português ou inglês |
| Botão **Don’t know the airport code? Pick a city** | Busca por cidade, aeroporto ou país e adiciona o código à rota |
| `GRU-LIS-MAD` ou `GRU LIS MAD` | Atalho só para códigos de 3 letras |
| `Valencia (Espanha)` ou `Santiago (CL)` | País entre parênteses para desfazer cidades homônimas |
| `GRU > LIS` ⏎ `MAD > CDG` | Linha nova começa um trecho separado (ex.: Lisboa→Madri de trem, sem arco) |

Também valem `->`, `→`, `,` e `;` como separadores. Quando a cidade tem mais de um aeroporto, o app usa o principal: São Paulo vira GRU, Nova York vira JFK e Londres vira LHR. Se o nome existe em mais de um país (Santiago, Valencia, San José…), o app escolhe o mais próximo das paradas vizinhas; a tabela de trechos mostra o país de cada parada pra você conferir.

## Logo

O símbolo é um globo-novelo em pixel art: os continentes em pontos (projeção ortográfica real), os fios do novelo como meridianos e a ponta solta virando a rota de um avião. Os arquivos estão em [`brand/`](brand/):

| Arquivo | Uso |
|---|---|
| `logo-light.svg` / `logo-dark.svg` | Logotipo com nome, fundo claro/escuro (há versões `-transparent`) |
| `symbol-light.svg` / `symbol-dark.svg` | Só o símbolo (grade 48×48) |
| `favicon.svg` | Favicon 16×16 desenhado à mão, troca de cor no modo escuro do sistema |
| `favicon-16/32/48.png`, `apple-touch-icon.png` | Ícones em PNG |
| `og-image.png` | Imagem de compartilhamento 1200×630 |

Os scripts `scripts/logo_*` regeram tudo.

## Vídeo sem servidor

O botão **Gerar vídeo**, na última tela do Wrapped, desenha cada quadro num `<canvas>` e codifica em H.264 com a API WebCodecs ([mp4-muxer](https://github.com/Vanilagy/mp4-muxer) monta o arquivo). São 14 s a 30 fps, que ficam prontos em poucos segundos. Em navegadores sem WebCodecs, o app grava o canvas em tempo real com `MediaRecorder` (WebM ou MP4).

**Postar como Stories** transforma cada tela do Wrapped numa imagem 1080×1920 (8 ou 9), cada uma com um visual tirado dos seus dados: mapa com as rotas, voltas na Terra e barra até a Lua, barras com os voos mais longos, mapa dos países, rotas saindo do aeroporto casa, o voo mais longo e o arco até o lugar mais longe, e os selos das conquistas. Tudo dentro da área segura dos Stories.

<img src="docs/stories.png" alt="Os stories do Wrapped" width="100%">
 No celular, um botão leva story por story ("Compartilhar story 1 de 9" → Instagram › Story → volta e toca de novo), marcando as já enviadas; também dá pra mandar todas de uma vez. No computador, salva uma por clique ou todas em `.zip`.

Depois de gerado, o botão vira **Salvar vídeo** e baixa no clique. Os botões **WhatsApp** e **Instagram** usam o menu de compartilhar do celular (Web Share API) com o arquivo anexado. No computador, o WhatsApp abre o WhatsApp Web com a mensagem pronta e o arquivo é baixado pra anexar. O Instagram não aceita posts direto de sites, então ali o arquivo é baixado com as instruções pra postar pelo celular.

## Rodando

Não tem build nem dependências pra instalar.

```bash
git clone https://github.com/strovertz/travel-recap.git
cd travel-recap
open index.html          # macOS · ou dê dois cliques no arquivo
```

Também roda servido por qualquer servidor estático (`python3 -m http.server`) ou pelo **GitHub Pages**: Settings → Pages → branch `main`, pasta `/`.

## Estrutura

```
travel-recap/
├── index.html              app inteiro: HTML, CSS e JS
├── data/
│   ├── airports.js         5.336 aeroportos comerciais + países (nome pt-BR, ISO, continente)
│   └── world.js            fronteiras dos países, Natural Earth 1:50m simplificado (todos os 241 países)
├── scripts/
│   └── build_airports.py   regera data/airports.js
└── docs/                   imagens deste README
```

As dependências de runtime são só [d3-geo](https://github.com/d3/d3-geo) (com d3-array) e [topojson-client](https://github.com/topojson/topojson-client), carregadas via jsDelivr. O mapa é desenhado em `<canvas>`: os países viram uma grade de pontos e as rotas usam `d3.geoInterpolate` com uma leve curva pra cima. O app gira a projeção automaticamente pra rota não ficar cortada na borda do mapa.

<details>
<summary><b>Regenerando a base de aeroportos</b></summary>

```bash
mkdir -p data-src && cd data-src
curl -LO https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv
npm pack i18n-iso-countries@7.11.0
mkdir i18n-iso-countries-7.11.0 && tar xzf i18n-iso-countries-7.11.0.tgz -C i18n-iso-countries-7.11.0
cd .. && DATA_DIR=./data-src/ python3 scripts/build_airports.py
```

O script fica com os aeroportos `large` e `medium` que têm código IATA, mais os `small` que têm voo regular. Para cada país, guarda o nome em português, o código numérico ISO (que liga o país ao polígono do mapa) e o continente.

</details>

<details>
<summary><b>Extras quando aberto no claude.ai</b></summary>

Rodando como artifact no claude.ai, o app liga dois recursos opcionais:

- **`downloads`:** o PNG é salvo direto, sem a janela de "clique direito para salvar"
- **`sample`:** o botão *Gerar com Claude* escreve curiosidades sobre cada parada, e o app consegue localizar cidades que não estão na base

Fora do claude.ai esses recursos simplesmente não aparecem, e todo o resto funciona igual.

</details>

## Números e estimativas

| Métrica | Como é calculada |
|---|---|
| Distância | Haversine (grande círculo), raio da Terra de 6.371 km |
| Horas de voo | `km / 820 + 25 min` por trecho |
| Volta ao mundo | km totais ÷ 40.075 km |
| Até a Lua | km totais ÷ 384.400 km |

## Créditos

- Aeroportos: [OurAirports](https://ourairports.com/data/), domínio público
- Mapa: [Natural Earth](https://www.naturalearthdata.com/) via [world-atlas](https://github.com/topojson/world-atlas)
- Nomes de países: [i18n-iso-countries](https://github.com/michaelwittig/node-i18n-iso-countries)
- Tipografia: [Space Grotesk](https://fonts.google.com/specimen/Space+Grotesk) e [Inter](https://rsms.me/inter/)

## App de gestão de viagens (AWS)

Na branch `feat/aws-trip-manager` o recap ganha um irmão: um app para planejar viagens em grupo (trechos, passagens, hospedagens, roteiro, despesas divididas, documentos, checklists e lembretes por e-mail), publicado em `https://travel.spoolnet.dev`. O recap continua o mesmo, agora em `/recap/`, e abre direto a rota de uma viagem do app com `/recap/#trip=<base64url de {"name","year","route"}>` (como rascunho, sem salvar).

| Camada | Serviço |
| --- | --- |
| Front (`web/`) | HTML + ES modules sem build, PWA, PT-BR/EN-US, servido do S3 |
| Borda | CloudFront no plano flat-rate Free, WAF, certificado ACM |
| API (`api/`) | uma Lambda Node.js 22 (arm64) atrás de function URL com OAC, em `/api/*` |
| Dados | DynamoDB tabela única sob demanda + S3 privado para documentos (URLs pré-assinadas) |
| Login | Cognito Essentials (login gerenciado, PKCE, Google opcional) |
| E-mail | SES para convites e lembretes (Lambda agendada pelo EventBridge) |
| Infra (`infra/`) | CloudFormation: `bootstrap`, `budget`, `data`, `auth`, `api`, `edge` |
| CI/CD (`.github/workflows/`) | `ci.yml` em PRs (testes, cfn-lint, checkov, gitleaks); `deploy.yml` em `main` via OIDC, com smoke test e rollback da API |

Teto de custo de US$ 10/mês com budget e alertas; o uso estimado vai de ≈ US$ 0,02 (pessoal) a ≈ US$ 1,52 (pico). Contrato de implementação em [`CONTRACT.md`](CONTRACT.md).

- [Runbook: primeiro deploy, operação, rollback, teardown e dev local](docs/aws/README.md)
- [Estimativa de custo](docs/aws/cost.md)

Rodar localmente (API em memória, sem AWS): `scripts/deploy/local-dev.sh` e abrir `http://localhost:8787`.
