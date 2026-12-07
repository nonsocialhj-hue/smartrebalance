import type { Pool, PoolAnalysis, PoolNetwork, PoolProtocol, PoolToken, PortfolioState, Transaction } from '../types';
import { uid } from '../utils/format';
import { amountsFromLiquidity } from './poolMath';
import { replay } from './ledger';

/**
 * Pools de liquidez concentrada: cadastro, eventos (depósito, retirada, taxas, conferência)
 * e métricas (valor, range, taxas, APR, perda impermanente). Tudo passa pelo livro-razão,
 * então caixa e histórico ficam sempre consistentes.
 */

const EPS = 1e-12;

export const PROTOCOLS: Record<PoolProtocol, string> = {
  ORCA: 'Orca',
  RAYDIUM: 'Raydium',
  METEORA: 'Meteora',
  UNISWAP: 'Uniswap v3',
  OTHER: 'Outro',
};
export const NETWORKS: Record<PoolNetwork, string> = {
  SOLANA: 'Solana',
  ETHEREUM: 'Ethereum',
  ARBITRUM: 'Arbitrum',
  BASE: 'Base',
  OTHER: 'Outra',
};
export const PROTOCOL_NETWORKS: Record<PoolProtocol, PoolNetwork[]> = {
  ORCA: ['SOLANA'],
  RAYDIUM: ['SOLANA'],
  METEORA: ['SOLANA'],
  UNISWAP: ['ETHEREUM', 'ARBITRUM', 'BASE', 'OTHER'],
  OTHER: ['SOLANA', 'ETHEREUM', 'ARBITRUM', 'BASE', 'OTHER'],
};

const STABLES = new Set(['USDC', 'USDT', 'DAI', 'USDC.E', 'USDBC', 'PYUSD', 'USDS', 'USDE', 'FDUSD']);
export const isStable = (t: PoolToken) => STABLES.has(t.symbol.toUpperCase());

/** Tokens comuns em pools → id da CoinGecko. */
export const KNOWN_POOL_TOKENS: Record<string, string> = {
  SOL: 'solana',
  WSOL: 'solana',
  ETH: 'ethereum',
  WETH: 'weth',
  BTC: 'bitcoin',
  WBTC: 'wrapped-bitcoin',
  CBBTC: 'coinbase-wrapped-btc',
  JUP: 'jupiter-exchange-solana',
  RAY: 'raydium',
  ORCA: 'orca',
  BONK: 'bonk',
  WIF: 'dogwifcoin',
  JTO: 'jito-governance-token',
  JITOSOL: 'jito-staked-sol',
  MSOL: 'msol',
  PYTH: 'pyth-network',
  LINK: 'chainlink',
  UNI: 'uniswap',
  ARB: 'arbitrum',
  OP: 'optimism',
  AERO: 'aerodrome-finance',
  USDC: 'usd-coin',
  USDT: 'tether',
  DAI: 'dai',
};

/** Preço em USD de um token de pool: stablecoin = 1; senão o ativo da carteira com o mesmo ID; senão a cotação própria. */
export function tokenPrice(state: PortfolioState, t: PoolToken): { price: number; updated_at: string | null; source: string } {
  if (isStable(t)) return { price: 1, updated_at: null, source: 'stable' };
  const id = t.provider_id.trim().toLowerCase();
  const asset = state.assets.find((a) => a.provider_id.toLowerCase() === id || a.symbol === t.symbol.toUpperCase());
  if (asset && asset.price > 0) return { price: asset.price, updated_at: asset.price_updated_at, source: asset.price_source };
  const tp = state.tokenPrices?.[id];
  if (tp && tp.price > 0) return { price: tp.price, updated_at: tp.updated_at, source: tp.source };
  // Último preço usado num evento da pool, como fallback.
  const last = state.transactions.find((x) => x.pool_id && x.price_a && state.pools.find((p) => p.id === x.pool_id)?.tokenA.provider_id === t.provider_id);
  if (last?.price_a) return { price: last.price_a, updated_at: last.date, source: 'TRADE' };
  return { price: 0, updated_at: null, source: 'none' };
}

/** Tokens de pools que precisam de cotação própria (não são stable nem ativos da carteira). */
export function poolTokensNeedingPrice(state: PortfolioState): PoolToken[] {
  const seen = new Map<string, PoolToken>();
  for (const p of state.pools ?? []) {
    if (p.status !== 'OPEN') continue;
    for (const t of [p.tokenA, p.tokenB]) {
      if (isStable(t)) continue;
      const id = t.provider_id.trim().toLowerCase();
      if (!id) continue;
      if (state.assets.some((a) => a.provider_id.toLowerCase() === id || a.symbol === t.symbol.toUpperCase())) continue;
      seen.set(id, t);
    }
  }
  return [...seen.values()];
}

export function poolName(p: Pool) {
  return `${p.tokenA.symbol}/${p.tokenB.symbol}`;
}

export function analyzePool(state: PortfolioState, pool: Pool, now = Date.now(), nearEdgePct = 5): PoolAnalysis {
  const priceA = tokenPrice(state, pool.tokenA).price;
  const priceB = tokenPrice(state, pool.tokenB).price;
  const ratio = priceB > 0 ? priceA / priceB : 0;
  const L = pool.status === 'OPEN' ? pool.liquidity ?? 0 : 0;
  const { a, b } = amountsFromLiquidity(L, ratio, pool.range_lower, pool.range_upper);
  const value = a * priceA + b * priceB;
  const lo = Math.min(pool.range_lower, pool.range_upper);
  const hi = Math.max(pool.range_lower, pool.range_upper);
  const status: PoolAnalysis['status'] = L <= EPS ? 'EMPTY' : ratio < lo ? 'BELOW' : ratio > hi ? 'ABOVE' : 'IN';
  const edgeDistancePct = status === 'IN' && ratio > 0 ? Math.min((ratio / lo - 1) * 100, (1 - ratio / hi) * 100) : 0;
  const deposited = pool.deposited_usd ?? 0;
  const withdrawn = pool.withdrawn_usd ?? 0;
  const feesCollected = (pool.fees_collected_usd ?? 0) + (pool.fees_reinvested_usd ?? 0);
  const feesPending = pool.status === 'OPEN' ? Math.max(0, pool.pending_fees_usd ?? 0) : 0;
  const feesTotal = feesCollected + feesPending;
  // Taxas reinvestidas já estão no valor da posição.
  const pnl = value + withdrawn + (pool.fees_collected_usd ?? 0) + feesPending - deposited;
  const holdValue = (pool.hold_a ?? 0) * priceA + (pool.hold_b ?? 0) * priceB;
  const valueExFees = value - (pool.fees_reinvested_usd ?? 0);
  const il = L > EPS ? valueExFees - holdValue : 0;
  const start = pool.first_deposit_at ? new Date(pool.first_deposit_at).getTime() : now;
  const end = pool.status === 'CLOSED' && pool.closed_at ? new Date(pool.closed_at).getTime() : now;
  const days = Math.max(0, (end - start) / 86_400_000);
  const netInvested = deposited - withdrawn;
  const capital = Math.max(netInvested, value, 1e-9);
  // APR só das taxas, anualizado sobre o capital na pool (mínimo de 1 dia para não explodir).
  const apr = days > 0 && capital > 0 ? (feesTotal / capital) * (365 / Math.max(1, days)) * 100 : 0;

  return {
    pool,
    name: poolName(pool),
    priceA,
    priceB,
    ratio,
    amountA: a,
    amountB: b,
    value,
    status,
    edgeDistancePct,
    nearEdge: status === 'IN' && edgeDistancePct < nearEdgePct,
    shareA: value > 0 ? ((a * priceA) / value) * 100 : 0,
    deposited,
    withdrawn,
    netInvested,
    feesCollected,
    feesPending,
    feesTotal,
    pnl,
    pnlPct: deposited > 0 ? (pnl / deposited) * 100 : 0,
    holdValue,
    il,
    ilPct: holdValue > 0 ? (il / holdValue) * 100 : 0,
    days,
    apr,
  };
}

export function analyzePools(state: PortfolioState): PoolAnalysis[] {
  return (state.pools ?? []).map((p) => analyzePool(state, p));
}

// ---------- Operações ----------

export interface NewPoolInput {
  protocol: PoolProtocol;
  network: PoolNetwork;
  tokenA: PoolToken;
  tokenB: PoolToken;
  range_lower: number;
  range_upper: number;
  fee_tier?: number | null;
  note?: string;
}

export interface PoolAmounts {
  amount_a: number;
  amount_b: number;
  price_a: number;
  price_b: number;
  date?: string;
  note?: string;
}

function tx(partial: Omit<Transaction, 'id' | 'date' | 'asset_symbol' | 'quantity' | 'price' | 'realized_pnl'> & { date?: string }): Transaction {
  return {
    asset_symbol: null,
    quantity: null,
    price: null,
    realized_pnl: null,
    ...partial,
    id: uid('tx'),
    date: partial.date ?? new Date().toISOString(),
  };
}

function validateAmounts(x: PoolAmounts, needBoth = false) {
  if (!(x.amount_a >= 0) || !(x.amount_b >= 0)) throw new Error('Quantidades inválidas.');
  if (x.amount_a + x.amount_b <= 0) throw new Error('Informe ao menos uma quantidade maior que zero.');
  if ((x.amount_a > 0 || needBoth) && !(x.price_a > 0)) throw new Error('Informe o preço do primeiro token.');
  if ((x.amount_b > 0 || needBoth) && !(x.price_b > 0)) throw new Error('Informe o preço do segundo token.');
}

/** Cria a pool e registra o primeiro depósito. */
export function createPool(state: PortfolioState, input: NewPoolInput, first: PoolAmounts, funding: 'CASH' | 'DEPOSIT'): PortfolioState {
  const symA = input.tokenA.symbol.trim().toUpperCase();
  const symB = input.tokenB.symbol.trim().toUpperCase();
  if (!symA || !symB) throw new Error('Informe os dois tokens do par.');
  if (symA === symB) throw new Error('Os dois tokens do par precisam ser diferentes.');
  if (!(input.range_lower > 0) || !(input.range_upper > input.range_lower)) throw new Error('Range inválido: o preço mínimo deve ser menor que o máximo.');
  const pool: Pool = {
    id: uid('pool'),
    protocol: input.protocol,
    network: input.network,
    tokenA: { symbol: symA, provider_id: (input.tokenA.provider_id || KNOWN_POOL_TOKENS[symA] || symA.toLowerCase()).trim() },
    tokenB: { symbol: symB, provider_id: (input.tokenB.provider_id || KNOWN_POOL_TOKENS[symB] || symB.toLowerCase()).trim() },
    range_lower: input.range_lower,
    range_upper: input.range_upper,
    fee_tier: input.fee_tier ?? null,
    status: 'OPEN',
    created_at: first.date ?? new Date().toISOString(),
    note: input.note,
    pending_fees_usd: null,
    pending_fees_at: null,
  };
  const withPool: PortfolioState = { ...state, pools: [...(state.pools ?? []), pool] };
  return poolDeposit(withPool, pool.id, first, funding);
}

export function poolDeposit(state: PortfolioState, poolId: string, x: PoolAmounts, funding: 'CASH' | 'DEPOSIT'): PortfolioState {
  const pool = state.pools.find((p) => p.id === poolId);
  if (!pool) throw new Error('Pool não encontrada.');
  validateAmounts(x);
  const total = x.amount_a * x.price_a + x.amount_b * x.price_b;
  const dep = tx({
    date: x.date,
    type: 'POOL_DEPOSIT',
    origin: 'MANUAL',
    total_usd: total,
    pool_id: pool.id,
    amount_a: x.amount_a,
    amount_b: x.amount_b,
    price_a: x.price_a,
    price_b: x.price_b,
    flow: 'CASH',
    note: x.note || `Liquidez em ${poolName(pool)}`,
  });
  const added: Transaction[] = [dep];
  if (funding === 'DEPOSIT') {
    added.push(
      tx({
        date: x.date,
        type: 'DEPOSIT',
        origin: 'MANUAL',
        total_usd: total,
        note: `Dinheiro novo para a pool ${poolName(pool)}`,
        linked_id: dep.id,
      }),
    );
  }
  return replay({ ...state, transactions: [...added, ...state.transactions] });
}

export function poolWithdraw(state: PortfolioState, poolId: string, pct: number, x: PoolAmounts, destination: 'CASH' | 'OUT'): PortfolioState {
  const pool = state.pools.find((p) => p.id === poolId);
  if (!pool) throw new Error('Pool não encontrada.');
  if (!(pct > 0 && pct <= 100)) throw new Error('Informe quanto retirar (de 1% a 100%).');
  validateAmounts(x);
  const total = x.amount_a * x.price_a + x.amount_b * x.price_b;
  const w = tx({
    date: x.date,
    type: 'POOL_WITHDRAW',
    origin: 'MANUAL',
    total_usd: total,
    pool_id: pool.id,
    amount_a: x.amount_a,
    amount_b: x.amount_b,
    price_a: x.price_a,
    price_b: x.price_b,
    pct,
    flow: 'CASH',
    note: x.note || `Retirada de ${pct.toLocaleString('pt-BR')}% de ${poolName(pool)}`,
  });
  const added: Transaction[] = [w];
  if (destination === 'OUT') {
    added.unshift(
      tx({
        date: x.date,
        type: 'WITHDRAWAL',
        origin: 'MANUAL',
        total_usd: total,
        note: `Retirada do valor sacado de ${poolName(pool)}`,
        linked_id: w.id,
      }),
    );
  }
  let next = replay({ ...state, transactions: [...added, ...state.transactions] });
  if (pct >= 100) next = closePool(next, poolId, x.date);
  return next;
}

export function poolFees(state: PortfolioState, poolId: string, x: PoolAmounts, flow: 'CASH' | 'REINVEST'): PortfolioState {
  const pool = state.pools.find((p) => p.id === poolId);
  if (!pool) throw new Error('Pool não encontrada.');
  validateAmounts(x, flow === 'REINVEST');
  const total = x.amount_a * x.price_a + x.amount_b * x.price_b;
  const t = tx({
    date: x.date,
    type: 'POOL_FEES',
    origin: 'MANUAL',
    total_usd: total,
    pool_id: pool.id,
    amount_a: x.amount_a,
    amount_b: x.amount_b,
    price_a: x.price_a,
    price_b: x.price_b,
    flow,
    note: x.note || (flow === 'REINVEST' ? `Taxas reinvestidas em ${poolName(pool)}` : `Taxas coletadas de ${poolName(pool)}`),
  });
  // Coletou: as taxas pendentes informadas antes deixam de valer.
  const pools = state.pools.map((p) => (p.id === poolId ? { ...p, pending_fees_usd: 0, pending_fees_at: t.date } : p));
  return replay({ ...state, pools, transactions: [t, ...state.transactions] });
}

/** Conferir com a DEX: as quantidades reais de agora recalibram a posição (não mexe no caixa). */
export function poolSync(state: PortfolioState, poolId: string, x: PoolAmounts): PortfolioState {
  const pool = state.pools.find((p) => p.id === poolId);
  if (!pool) throw new Error('Pool não encontrada.');
  validateAmounts(x, true);
  const t = tx({
    date: x.date,
    type: 'POOL_SYNC',
    origin: 'MANUAL',
    total_usd: x.amount_a * x.price_a + x.amount_b * x.price_b,
    pool_id: pool.id,
    amount_a: x.amount_a,
    amount_b: x.amount_b,
    price_a: x.price_a,
    price_b: x.price_b,
    note: x.note || `Posição conferida na DEX (${poolName(pool)})`,
  });
  return replay({ ...state, transactions: [t, ...state.transactions] });
}

export function setPendingFees(state: PortfolioState, poolId: string, usdValue: number): PortfolioState {
  if (!(usdValue >= 0)) throw new Error('Valor inválido.');
  const now = new Date().toISOString();
  return { ...state, pools: state.pools.map((p) => (p.id === poolId ? { ...p, pending_fees_usd: usdValue, pending_fees_at: now } : p)) };
}

export function editPool(state: PortfolioState, poolId: string, patch: Partial<Pick<Pool, 'protocol' | 'network' | 'range_lower' | 'range_upper' | 'fee_tier' | 'note' | 'tokenA' | 'tokenB'>>): PortfolioState {
  if (patch.range_lower !== undefined || patch.range_upper !== undefined) {
    const p = state.pools.find((x) => x.id === poolId);
    const lo = patch.range_lower ?? p?.range_lower ?? 0;
    const hi = patch.range_upper ?? p?.range_upper ?? 0;
    if (!(lo > 0 && hi > lo)) throw new Error('Range inválido: o preço mínimo deve ser menor que o máximo.');
  }
  return replay({ ...state, pools: state.pools.map((p) => (p.id === poolId ? { ...p, ...patch } : p)) });
}

export function closePool(state: PortfolioState, poolId: string, date?: string): PortfolioState {
  return { ...state, pools: state.pools.map((p) => (p.id === poolId ? { ...p, status: 'CLOSED', closed_at: date ?? new Date().toISOString(), pending_fees_usd: 0 } : p)) };
}

export function reopenPool(state: PortfolioState, poolId: string): PortfolioState {
  return { ...state, pools: state.pools.map((p) => (p.id === poolId ? { ...p, status: 'OPEN', closed_at: null } : p)) };
}

/** Exclui a pool e todos os eventos dela (e os aportes/retiradas vinculados). */
export function deletePool(state: PortfolioState, poolId: string): PortfolioState {
  const ids = new Set(state.transactions.filter((t) => t.pool_id === poolId).map((t) => t.id));
  return replay({
    ...state,
    pools: state.pools.filter((p) => p.id !== poolId),
    transactions: state.transactions.filter((t) => !ids.has(t.id) && !(t.linked_id && ids.has(t.linked_id))),
  });
}
