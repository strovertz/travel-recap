# Recap de viagem

App web para gerar o recap das suas viagens: você digita a rota com códigos IATA ou nomes de cidades (`GRU > LIS > MAD > CDG > GRU`) e ele traça os arcos num mapa-múndi de pontos, com países visitados acesos.

## Funcionalidades

- Rotas em arco (grande círculo) com animação; enquadramento automático da rota ou mapa-múndi inteiro
- Km totais, trechos, cidades, países, continentes, horas de voo estimadas, trecho mais longo/curto, extremos norte/sul
- Várias viagens salvas (localStorage), cada uma com ano
- **Recap do ano**: todas as rotas do ano num mapa só
- Exporta o recap como PNG 1080×1350 (formato de post)
- Linha nova na rota = trecho separado (ex.: um deslocamento por terra)

## Rodando local

É um site estático, sem build:

```bash
git clone https://github.com/strovertz/travel-recap.git && cd travel-recap
python3 -m http.server 8000
# abra http://localhost:8000
```

Precisa ser servido por HTTP (não `file://`), porque o app carrega `airports.json` e `world.json` via `fetch`.

## Estrutura

| Arquivo | O quê |
|---|---|
| `index.html` | App inteiro (HTML, CSS e JS); usa d3 e topojson via cdnjs |
| `airports.json` | ~5.300 aeroportos comerciais com código IATA, cidade, país, coordenadas + tabela de países (nome em pt-BR, código numérico ISO, continente) |
| `world.json` | Fronteiras dos países (Natural Earth 1:50m, via world-atlas) |
| `scripts/build_airports.py` | Regera `airports.json` |

### Regenerando os dados de aeroportos

```bash
mkdir -p data && cd data
curl -LO https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv
npm pack i18n-iso-countries@7.11.0 && mkdir i18n-iso-countries-7.11.0 && tar xzf i18n-iso-countries-7.11.0.tgz -C i18n-iso-countries-7.11.0
cd .. && DATA_DIR=./data/ python3 scripts/build_airports.py
```

## Recursos do claude.ai

Quando aberto como artifact no claude.ai, o app usa duas capacidades opcionais: `downloads` (salvar o PNG direto) e `sample` (curiosidades sobre as paradas e localizar cidades fora da base, via Claude). Fora do claude.ai elas ficam desligadas e o app funciona normalmente: o PNG abre numa janela para salvar com clique direito.

## Créditos dos dados

- Aeroportos: [OurAirports](https://ourairports.com/data/) (domínio público)
- Mapa: [Natural Earth](https://www.naturalearthdata.com/) via [world-atlas](https://github.com/topojson/world-atlas)
- Nomes de países: [i18n-iso-countries](https://github.com/michaelwittig/node-i18n-iso-countries)

Distâncias em linha de grande círculo. Horas de voo são estimativas (≈ 820 km/h + 25 min por trecho).
