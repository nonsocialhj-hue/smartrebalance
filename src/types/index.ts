// Modelo de domínio do SmartRebalance.
// Todos os pesos (target_weight, cashTarget, tolerância) são expressos em pontos
// percentuais sobre o PATRIMÔNIO TOTAL. Regra de consistência:
//   soma(target_weight dos ativos) + cashTarget = 100

export type AssetClass = 'CRYPTO' | 'STOCK_BR' | 'STOCK_US' | 'CASH';

export type PriceSource = 'API' | 'MANUAL' | 'SIMULATION' | 'SEED' | 'TRADE';

export interface Asset {
  id: string;
  symbol: string; // ex.: SOL
  name: string; // ex.: Solana
  asset_class: AssetClass;
  /** Identificador no provedor de preço (ex.: id da CoinGecko "solana"). */
  provider_id: string;
  quantity: number;
  /** Preço médio de aquisição (PM), em USD. */
  avg_price: number;
  /** Último preço conhecido, em USD. */
  price: number;
  price_updated_at: string | null; // ISO
  price_source: PriceSource;
  /** Peso alvo em % do patrimônio total. */
  target_weight: number;
  /** Calculado pelo histórico: preço da última venda (referência para realizar lucro de novo). */
  last_sell_price?: number | null;
  /** Calculado pelo histórico: preço da última compra (referência para comprar mais barato). */
  last_buy_price?: number | null;
}

export interface CashBalance {
  symbol: string; // USDC / USDT
  amount: number; // USD
}

/**
 * BUY / SELL / DEPOSIT / WITHDRAWAL: movimentos normais.
 * ADJUST_CASH: fixa o saldo do caixa em `total_usd` (valor absoluto, ex.: saldo real da corretora).
 * ADJUST_POSITION: fixa a posição do ativo em `quantity` com preço médio `price` (valores absolutos).
 */
export type TransactionType =
  | 'BUY'
  | 'SELL'
  | 'DEPOSIT'
  | 'WITHDRAWAL'
  | 'ADJUST_CASH'
  | 'ADJUST_POSITION'
  | 'POOL_DEPOSIT'
  | 'POOL_WITHDRAW'
  | 'POOL_FEES'
  | 'POOL_SYNC';
export type TransactionOrigin = 'MANUAL' | 'REBALANCE';

export interface Transaction {
  id: string;
  date: string; // ISO
  type: TransactionType;
  origin: TransactionOrigin;
  asset_symbol: string | null; // null para aportes/retiradas de caixa
  quantity: number | null;
  price: number | null;
  total_usd: number;
  /** Lucro realizado em vendas: (preço - PM) * quantidade. */
  realized_pnl: number | null;
  note?: string;
  /** Aporte criado junto com uma compra "Novo aporte": editar/excluir a compra atualiza o aporte. */
  linked_id?: string;
  /** Calculado no recálculo do histórico: quanto um ajuste somou (ou tirou) do capital investido. */
  contribution_delta?: number;
  /** Eventos de pool. Quantidades e preços dos dois tokens no momento do evento. */
  pool_id?: string;
  amount_a?: number;
  amount_b?: number;
  price_a?: number;
  price_b?: number;
  /** POOL_WITHDRAW: % da liquidez retirada (0–100). */
  pct?: number;
  /** POOL_DEPOSIT: CASH (sai do caixa) · POOL_WITHDRAW/POOL_FEES: CASH (entra no caixa) ou REINVEST (taxas voltam para a pool). */
  flow?: 'CASH' | 'REINVEST';
}

// ---------- Pools de liquidez concentrada ----------

export type PoolProtocol = 'ORCA' | 'RAYDIUM' | 'METEORA' | 'UNISWAP' | 'OTHER';
export type PoolNetwork = 'SOLANA' | 'ETHEREUM' | 'ARBITRUM' | 'BASE' | 'OTHER';

export interface PoolToken {
  symbol: string;
  /** ID da CoinGecko para cotação automática. Stablecoins valem $ 1. */
  provider_id: string;
}

export interface Pool {
  id: string;
  protocol: PoolProtocol;
  network: PoolNetwork;
  tokenA: PoolToken; // ex.: SOL
  tokenB: PoolToken; // ex.: USDC
  /** Faixa de preço de A cotado em B (ex.: SOL entre 120 e 200 USDC). */
  range_lower: number;
  range_upper: number;
  fee_tier?: number | null; // % (ex.: 0,05)
  status: 'OPEN' | 'CLOSED';
  created_at: string;
  closed_at?: string | null;
  note?: string;
  /** Taxas ainda não coletadas, informadas à mão a partir da DEX. */
  pending_fees_usd?: number | null;
  pending_fees_at?: string | null;
  // ---- calculado pelo histórico (replay) ----
  liquidity?: number;
  hold_a?: number;
  hold_b?: number;
  deposited_usd?: number;
  withdrawn_usd?: number;
  fees_collected_usd?: number;
  fees_reinvested_usd?: number;
  first_deposit_at?: string | null;
}

export interface TokenPrice {
  price: number;
  updated_at: string | null;
  source: PriceSource;
}

export interface PoolAnalysis {
  pool: Pool;
  name: string;
  priceA: number;
  priceB: number;
  /** Preço de A em B (o que o range usa). */
  ratio: number;
  amountA: number;
  amountB: number;
  value: number;
  status: 'IN' | 'BELOW' | 'ABOVE' | 'EMPTY';
  /** Distância em % até a borda mais próxima (quando dentro do range). */
  edgeDistancePct: number;
  nearEdge: boolean;
  shareA: number; // % do valor em A
  deposited: number;
  withdrawn: number;
  netInvested: number;
  feesCollected: number;
  feesPending: number;
  feesTotal: number;
  /** Resultado total: valor + saques + taxas para o caixa + pendentes − depósitos. */
  pnl: number;
  pnlPct: number;
  holdValue: number;
  /** Perda impermanente (valor da posição − valor se tivesse só segurado), sem taxas. */
  il: number;
  ilPct: number;
  days: number;
  apr: number;
}


/**
 * CASH_FLOOR: caixa mínimo + vender lucro + comprar quedas (sem meta por moeda).
 * TARGETS: rebalanceamento clássico com meta de peso por ativo.
 */
export type Strategy = 'CASH_FLOOR' | 'TARGETS';

export interface Settings {
  strategy: Strategy;
  cashTarget: number; // % (padrão 20) — no modo CASH_FLOOR é o caixa MÍNIMO
  tolerance: number; // pontos percentuais (padrão 3)
  minTradeUsd: number; // ignora ajustes menores que isso
  autoRefreshPrices: boolean;
  priceCacheTtlSec: number;
  /** Sugerir realizar lucro quando um ativo sobe X% acima do preço médio (ou da última venda). */
  takeProfitEnabled: boolean;
  takeProfitPct: number;
  /** Comprar quando um ativo cai X% abaixo do preço médio (ou da última compra). */
  buyDipPct: number;
  /** Cada compra na queda usa no máximo este % do caixa disponível. */
  maxCashPerBuyPct: number;
}

export interface PriceStatus {
  state: 'idle' | 'loading' | 'ok' | 'error';
  message: string | null;
  last_success_at: string | null;
}

export interface SimulationSnapshot {
  /** Preços antes da simulação, para desfazer. */
  prices: Record<string, { price: number; source: PriceSource; updated_at: string | null }>;
  started_at: string;
}

export interface PortfolioState {
  version: 1;
  assets: Asset[];
  cash: CashBalance;
  transactions: Transaction[];
  pools: Pool[];
  /** Cotações de tokens usados só em pools (os demais vêm dos ativos). */
  tokenPrices: Record<string, TokenPrice>;
  settings: Settings;
  priceStatus: PriceStatus;
  simulation: SimulationSnapshot | null;
}

// ---- Saídas do motor de rebalanceamento ----

export type SuggestionAction = 'SELL' | 'BUY' | 'HOLD';

export interface PositionAnalysis {
  asset: Asset;
  value: number;
  currentWeight: number; // %
  targetWeight: number; // %
  targetValue: number;
  deviation: number; // pp (atual - alvo)
  diffUsd: number; // valor atual - valor alvo
  outOfBand: boolean;
  pnl: number; // não realizado
  pnlPct: number;
  /** Preço de referência para lucro: maior entre PM e última venda. */
  profitRef: number;
  /** Quanto o preço subiu desde a referência, em %. */
  gainSinceRef: number;
  /** Valor em USD que "subiu" desde a referência: vender isso embolsa o ganho. */
  profitUsd: number;
  /** Referência para comprar barato: menor entre PM e última compra. */
  dipRef: number;
  /** Quanto o preço caiu (negativo) ou subiu desde dipRef, em %. */
  changeSinceDipRef: number;
  /** Quanto comprar para repor o valor que a posição perdeu desde dipRef. */
  dipUsd: number;
}

export interface Suggestion {
  assetId: string;
  /** REBALANCE: voltar à meta · PROFIT: realizar lucro · CASH: ajustar o caixa à meta. */
  reason: 'REBALANCE' | 'PROFIT' | 'CASH' | 'DIP';
  symbol: string;
  action: SuggestionAction;
  /** Valor em USD a negociar (sempre positivo). */
  amountUsd: number;
  quantity: number;
  price: number;
  /** Para compras: valor ideal antes do limite de caixa. */
  idealUsd: number;
  limitedByCash: boolean;
  message: string;
  analysis: PositionAnalysis;
}

export interface CashAnalysis {
  amount: number;
  currentWeight: number;
  targetWeight: number;
  targetValue: number;
  deviation: number;
  diffUsd: number;
  outOfBand: boolean;
  message: string;
}

export interface PortfolioSummary {
  totalEquity: number;
  assetsValue: number;
  assetsWeight: number;
  assetsTargetWeight: number;
  cash: CashAnalysis;
  unrealizedPnl: number;
  realizedPnl: number;
  totalPnl: number;
  netContributions: number;
  totalReturnPct: number;
  positions: PositionAnalysis[];
  suggestions: Suggestion[];
  targetsSum: number; // soma dos alvos dos ativos + caixa
  targetsConsistent: boolean;
  /** true quando as metas não fecham 100% e o motor usa metas proporcionais. */
  usingEffectiveTargets: boolean;
  pools: PoolAnalysis[];
  poolsValue: number;
}
