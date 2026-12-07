# SmartRebalance

Portfólio inteligente de cripto (pronto para ações) que mantém **80% em ativos / 20% em caixa (USDC/USDT)** e calcula quanto comprar ou vender quando o preço muda.

## Rodar

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # testes do motor de rebalanceamento (vitest)
npm run build        # build de produção em dist/
npm run build:single # um único index.html autocontido em dist-single/
```

## Publicação (GitHub Pages)

A cada push na branch `main`, o workflow `.github/workflows/deploy.yml` roda os testes, gera o build e publica em
`https://<seu-usuario>.github.io/<nome-do-repo>/`. Na primeira vez, ative em **Settings → Pages → Source: GitHub Actions**.
Online, as cotações vêm direto da CoinGecko e atualizam sozinhas.

## Estrutura

```
src/
  types/            modelo de domínio (Asset com asset_class, Transaction, Settings…)
  data/seed.ts      carteira de exemplo 80/20 + mapa de tickers → id CoinGecko
  engine/
    rebalance.ts    motor puro: patrimônio, pesos, desvios, sugestões (VENDER/COMPRAR)
    portfolio.ts    operações puras: compra (PM), venda (lucro realizado), aporte, simulação
  services/
    storage.ts      StorageService (localStorage) + backup JSON com validação
    prices/         PriceProviderAdapter, CoinGeckoAdapter, ManualPriceAdapter, registry, cache
  hooks/usePortfolio.ts  estado central, persistência e sincronização de preços
  components/       tela única: O que fazer agora, Resumo, Carteira, Histórico;
                    janela Registrar (compra/venda/aporte/correção) e janela Configurações
```

## Controle do caixa e das operações

- O **histórico é a fonte da verdade** (`engine/ledger.ts`): caixa, quantidade, preço médio e lucro realizado são recalculados em ordem cronológica a cada mudança.
- **Ajustar caixa:** informa o saldo real da corretora; registra um `ADJUST_CASH` e a diferença conta como aporte/retirada.
- **Ajustar posição:** fixa quantidade e PM de um ativo (`ADJUST_POSITION`), sem mexer no caixa.
- **Editar/excluir** qualquer compra, venda, aporte ou ajuste (data, quantidade, preço). Edições que deixariam o caixa negativo ou venderiam mais do que havia são recusadas.
- Compras e vendas aceitam data retroativa.

## Estratégia padrão: Caixa mínimo (`engine/cashFloor.ts`)

Sem meta por moeda. Regras (configuráveis em Configurações → Regras):
1. **Vender o lucro** quando uma moeda sobe X% (padrão 20%) acima do preço médio ou da última venda: vende só o que subiu, mantendo o valor investido.
2. **Repor o caixa mínimo** (padrão 20%): se o caixa ficar abaixo, vende parte do lucro das moedas no positivo. Nunca sugere vender no prejuízo.
3. **Comprar na queda** quando uma moeda cai Y% (padrão 10%) abaixo do preço médio ou da última compra: repõe o valor perdido, usando no máximo Z% (padrão 50%) do caixa por compra.

## Pools de liquidez (`engine/pools.ts`, `engine/poolMath.ts`)

Liquidez concentrada (Orca, Raydium, Meteora, Uniswap v3), lançada à mão com cotações automáticas:
- Cadastro: par, range (preço de A em B), protocolo, rede, taxa e o primeiro depósito (do caixa ou dinheiro novo).
- Eventos no histórico: depósito, retirada (% da posição), coleta de taxas (para o caixa ou reinvestidas) e "Conferir com a DEX" (recalibra a posição com as quantidades reais).
- Métricas: valor atual e composição, status do range (no range, perto da borda, fora), taxas coletadas + pendentes, APR das taxas, resultado total e perda impermanente vs. só segurar.
- O valor das pools conta como ativo na regra do caixa mínimo.

## Estratégia alternativa: Metas por moeda (`engine/rebalance.ts`)

## Regras do motor

- `Patrimônio = Σ(qtd × preço) + caixa`; alvos em % do patrimônio; `Σ alvos dos ativos + meta de caixa = 100%`.
- Fora da banda (|peso atual − alvo| > tolerância, em pontos percentuais):
  - acima do alvo → **vender** a diferença para o caixa (lucro realizado registrado);
  - abaixo do alvo → **comprar** com o caixa livre (o caixa nunca é levado abaixo de `meta − banda`; se faltar caixa, a compra é reduzida proporcionalmente).
- Se, depois disso, o caixa continuar fora da banda, o motor apara (ou reforça) as posições que estão acima (ou abaixo) do alvo, mesmo dentro da banda.
- Ajustes menores que o "ajuste mínimo" são ignorados.

## Extensibilidade

- **Ações:** crie um adaptador que implemente `PriceProviderAdapter` (ex.: Brapi para `STOCK_BR`) e troque a entrada em `services/prices/registry.ts`. O motor não muda. Hoje `STOCK_BR`/`STOCK_US` usam preço manual.
- **Backend:** implemente `StorageService` (load/save/clear) chamando sua API e troque a instância exportada em `services/storage.ts`.
