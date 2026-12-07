import type { Asset, PortfolioState, Settings, Transaction } from '../types';
import { createPool, poolFees, setPendingFees } from '../engine/pools';
import { amountsFromLiquidity } from '../engine/poolMath';

export const DEFAULT_SETTINGS: Settings = {
  strategy: 'CASH_FLOOR',
  cashTarget: 20,
  tolerance: 3,
  minTradeUsd: 1,
  autoRefreshPrices: true,
  priceCacheTtlSec: 60,
  takeProfitEnabled: true,
  takeProfitPct: 20,
  buyDipPct: 10,
  maxCashPerBuyPct: 50,
};

/** Mapa de tickers conhecidos → id da CoinGecko e nome. Usado para sugerir ao cadastrar um ticker novo. */
export const KNOWN_CRYPTO: Record<string, { id: string; name: string }> = {
  BTC: { id: 'bitcoin', name: 'Bitcoin' },
  ETH: { id: 'ethereum', name: 'Ethereum' },
  SOL: { id: 'solana', name: 'Solana' },
  LINK: { id: 'chainlink', name: 'Chainlink' },
  ADA: { id: 'cardano', name: 'Cardano' },
  AVAX: { id: 'avalanche-2', name: 'Avalanche' },
  DOT: { id: 'polkadot', name: 'Polkadot' },
  MATIC: { id: 'matic-network', name: 'Polygon' },
  POL: { id: 'polygon-ecosystem-token', name: 'Polygon' },
  XRP: { id: 'ripple', name: 'XRP' },
  BNB: { id: 'binancecoin', name: 'BNB' },
  DOGE: { id: 'dogecoin', name: 'Dogecoin' },
  ATOM: { id: 'cosmos', name: 'Cosmos' },
  UNI: { id: 'uniswap', name: 'Uniswap' },
  AAVE: { id: 'aave', name: 'Aave' },
  ARB: { id: 'arbitrum', name: 'Arbitrum' },
  OP: { id: 'optimism', name: 'Optimism' },
  NEAR: { id: 'near', name: 'NEAR' },
  SUI: { id: 'sui', name: 'Sui' },
  TON: { id: 'the-open-network', name: 'Toncoin' },
  TRX: { id: 'tron', name: 'TRON' },
  RNDR: { id: 'render-token', name: 'Render' },
  INJ: { id: 'injective-protocol', name: 'Injective' },
};

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

/**
 * Carteira de exemplo: aporte de $ 10.000 dividido 80/20.
 * Alvos: BTC 30% · ETH 22% · SOL 18% · LINK 10% · Caixa 20% = 100%.
 * Os preços "atuais" diferem dos preços de compra para que a central de
 * rebalanceamento já mostre algo acionável (SOL valorizou e estourou a banda).
 */
export function createSampleState(): PortfolioState {
  const now = new Date().toISOString();
  const mk = (
    symbol: string,
    name: string,
    provider_id: string,
    invested: number,
    avg: number,
    current: number,
    target: number,
  ): Asset => ({
    id: `asset_${symbol.toLowerCase()}`,
    symbol,
    name,
    asset_class: 'CRYPTO',
    provider_id,
    quantity: invested / avg,
    avg_price: avg,
    price: current,
    price_updated_at: now,
    price_source: 'SEED',
    target_weight: target,
  });

  const assets: Asset[] = [
    mk('BTC', 'Bitcoin', 'bitcoin', 3000, 88000, 95000, 30),
    mk('ETH', 'Ethereum', 'ethereum', 2200, 3600, 3400, 22),
    mk('SOL', 'Solana', 'solana', 1800, 140, 195, 18),
    mk('LINK', 'Chainlink', 'chainlink', 1000, 22, 20, 10),
  ];

  const transactions: Transaction[] = [
    {
      id: 'tx_seed_dep',
      date: daysAgo(45),
      type: 'DEPOSIT',
      origin: 'MANUAL',
      asset_symbol: null,
      quantity: null,
      price: null,
      total_usd: 10000,
      realized_pnl: null,
      note: 'Aporte inicial (exemplo)',
    },
    ...assets.map((a, i) => ({
      id: `tx_seed_${a.symbol}`,
      date: daysAgo(44 - i),
      type: 'BUY' as const,
      origin: 'MANUAL' as const,
      asset_symbol: a.symbol,
      quantity: a.quantity,
      price: a.avg_price,
      total_usd: a.quantity * a.avg_price,
      realized_pnl: null,
      note: 'Compra inicial (exemplo)',
    })),
  ];

  const base: PortfolioState = {
    version: 1,
    assets,
    cash: { symbol: 'USDC', amount: 2000 },
    transactions: transactions.reverse(),
    pools: [],
    tokenPrices: {},
    settings: { ...DEFAULT_SETTINGS },
    priceStatus: { state: 'idle', message: null, last_success_at: null },
    simulation: null,
  };

  // Pool de exemplo: SOL/USDC na Orca, range 160–240, aberta há 20 dias com dinheiro novo.
  const one = amountsFromLiquidity(1, 180, 160, 240);
  let st = createPool(
    base,
    {
      protocol: 'ORCA',
      network: 'SOLANA',
      tokenA: { symbol: 'SOL', provider_id: 'solana' },
      tokenB: { symbol: 'USDC', provider_id: 'usd-coin' },
      range_lower: 160,
      range_upper: 240,
      fee_tier: 0.04,
      note: 'Exemplo',
    },
    { amount_a: 4, amount_b: (4 * one.b) / one.a, price_a: 180, price_b: 1, date: daysAgo(20), note: 'Pool de exemplo' },
    'DEPOSIT',
  );
  const poolId = st.pools[0].id;
  st = poolFees(st, poolId, { amount_a: 0.05, amount_b: 9.5, price_a: 188, price_b: 1, date: daysAgo(8) }, 'CASH');
  st = setPendingFees(st, poolId, 6.4);
  return st;
}

/** Estado vazio para começar do zero (mantém as configurações padrão 80/20). */
export function createEmptyState(): PortfolioState {
  return {
    version: 1,
    assets: [],
    cash: { symbol: 'USDC', amount: 0 },
    transactions: [],
    pools: [],
    tokenPrices: {},
    settings: { ...DEFAULT_SETTINGS },
    priceStatus: { state: 'idle', message: null, last_success_at: null },
    simulation: null,
  };
}
