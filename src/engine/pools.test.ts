import { describe, expect, it } from 'vitest';
import { createEmptyState } from '../data/seed';
import { amountsFromLiquidity, liquidityForValue, liquidityFromAmounts } from './poolMath';
import { analyzePool, createPool, deletePool, poolFees, poolSync, poolWithdraw, setPendingFees } from './pools';
import { applyCashMovement, setPrices } from './portfolio';
import { deleteTransaction } from './ledger';
import { summarize } from './rebalance';
import type { PortfolioState } from '../types';

const D = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();

/** SOL/USDC com range 120–200, depósito com SOL a 150: 1 SOL + o USDC proporcional. */
function base() {
  let st = applyCashMovement(createEmptyState(), 'DEPOSIT', 1000, undefined, D(31));
  const L1 = liquidityFromAmounts(1, 0, 150, 120, 200); // só para descobrir a proporção
  void L1;
  const one = amountsFromLiquidity(1, 150, 120, 200);
  const usdcPerSol = one.b / one.a;
  st = createPool(
    st,
    { protocol: 'ORCA', network: 'SOLANA', tokenA: { symbol: 'SOL', provider_id: 'solana' }, tokenB: { symbol: 'USDC', provider_id: 'usd-coin' }, range_lower: 120, range_upper: 200 },
    { amount_a: 2, amount_b: 2 * usdcPerSol, price_a: 150, price_b: 1, date: D(30) },
    'CASH',
  );
  const setSol = (s: PortfolioState, price: number) => ({ ...s, tokenPrices: { solana: { price, updated_at: new Date().toISOString(), source: 'API' as const } } });
  return { st: setSol(st, 150), setSol, usdcPerSol, poolId: st.pools[0].id };
}

describe('pools de liquidez', () => {
  it('matemática: depósito e leitura ao mesmo preço devolvem as mesmas quantidades', () => {
    const r = amountsFromLiquidity(1, 150, 120, 200);
    const L = liquidityFromAmounts(2, (2 * r.b) / r.a, 150, 120, 200);
    const back = amountsFromLiquidity(L, 150, 120, 200);
    expect(back.a).toBeGreaterThan(1.9);
    expect(back.a).toBeLessThan(2.1);
    expect(liquidityForValue(2 * 150 + (2 * r.b) / r.a, 150, 1, 120, 200)).toBeCloseTo(L, 6);
  });

  it('depositar do caixa: valor da pool igual ao depositado, caixa reduzido', () => {
    const { st, usdcPerSol } = base();
    const a = analyzePool(st, st.pools[0]);
    const dep = 2 * 150 + 2 * usdcPerSol;
    expect(a.value).toBeCloseTo(dep, 4);
    expect(st.cash.amount).toBeCloseTo(1000 - dep, 6);
    expect(a.status).toBe('IN');
    expect(summarize(st).totalEquity).toBeCloseTo(1000, 4);
  });

  it('preço acima do range: posição toda em USDC e status ABOVE', () => {
    const { st, setSol } = base();
    const a = analyzePool(setSol(st, 250), st.pools[0]);
    expect(a.status).toBe('ABOVE');
    expect(a.amountA).toBe(0);
    expect(a.amountB).toBeGreaterThan(0);
    expect(a.il).toBeLessThan(0); // perdeu a alta do SOL em relação a só segurar
  });

  it('perda impermanente é zero sem variação de preço', () => {
    const { st } = base();
    expect(Math.abs(analyzePool(st, st.pools[0]).il)).toBeLessThan(1e-6);
  });

  it('taxas coletadas vão para o caixa e entram no APR', () => {
    const { st, poolId } = base();
    const s2 = poolFees(st, poolId, { amount_a: 0.05, amount_b: 5, price_a: 150, price_b: 1 }, 'CASH');
    const a = analyzePool(s2, s2.pools[0]);
    expect(s2.cash.amount).toBeCloseTo(st.cash.amount + 12.5, 6);
    expect(a.feesTotal).toBeCloseTo(12.5, 6);
    expect(a.apr).toBeGreaterThan(0);
    expect(a.pnl).toBeCloseTo(12.5, 4);
  });

  it('taxas pendentes contam no resultado e no patrimônio', () => {
    const { st, poolId } = base();
    const s2 = setPendingFees(st, poolId, 7);
    expect(analyzePool(s2, s2.pools[0]).pnl).toBeCloseTo(7, 4);
    expect(summarize(s2).totalEquity).toBeCloseTo(1007, 4);
  });

  it('retirar 50% reduz a posição pela metade e devolve ao caixa', () => {
    const { st, poolId } = base();
    const a0 = analyzePool(st, st.pools[0]);
    const s2 = poolWithdraw(st, poolId, 50, { amount_a: a0.amountA / 2, amount_b: a0.amountB / 2, price_a: 150, price_b: 1 }, 'CASH');
    const a1 = analyzePool(s2, s2.pools[0]);
    expect(a1.value).toBeCloseTo(a0.value / 2, 4);
    expect(s2.cash.amount).toBeCloseTo(st.cash.amount + a0.value / 2, 4);
    expect(summarize(s2).totalEquity).toBeCloseTo(1000, 4);
  });

  it('retirar 100% fecha a pool', () => {
    const { st, poolId } = base();
    const a0 = analyzePool(st, st.pools[0]);
    const s2 = poolWithdraw(st, poolId, 100, { amount_a: a0.amountA, amount_b: a0.amountB, price_a: 150, price_b: 1 }, 'CASH');
    expect(s2.pools[0].status).toBe('CLOSED');
    expect(s2.cash.amount).toBeCloseTo(1000, 4);
  });

  it('conferir com a DEX recalibra a posição', () => {
    const { st, poolId } = base();
    const s2 = poolSync(st, poolId, { amount_a: 3, amount_b: 100, price_a: 150, price_b: 1 });
    const a = analyzePool(s2, s2.pools[0]);
    expect(a.value).toBeGreaterThan(analyzePool(st, st.pools[0]).value);
    expect(s2.cash.amount).toBeCloseTo(st.cash.amount, 6);
  });

  it('pool com dinheiro novo: excluir o depósito remove o aporte vinculado', () => {
    let st = createEmptyState();
    st = createPool(
      st,
      { protocol: 'UNISWAP', network: 'BASE', tokenA: { symbol: 'ETH', provider_id: 'ethereum' }, tokenB: { symbol: 'USDC', provider_id: 'usd-coin' }, range_lower: 2500, range_upper: 4000 },
      { amount_a: 0.1, amount_b: 300, price_a: 3200, price_b: 1 },
      'DEPOSIT',
    );
    expect(st.transactions.length).toBe(2);
    expect(st.cash.amount).toBeCloseTo(0, 6);
    const dep = st.transactions.find((t) => t.type === 'POOL_DEPOSIT')!;
    const back = deleteTransaction(st, dep.id);
    expect(back.transactions.length).toBe(0);
    expect(deletePool(st, st.pools[0].id).pools.length).toBe(0);
  });

  it('pools contam como ativo na regra do caixa mínimo', () => {
    const { st } = base();
    const s = summarize(st);
    expect(s.poolsValue).toBeGreaterThan(0);
    expect(s.cash.currentWeight).toBeCloseTo((st.cash.amount / 1000) * 100, 4);
  });

  it('preço de token da carteira é reaproveitado pela pool', () => {
    const { st } = base();
    const withAsset = setPrices(
      { ...st, tokenPrices: {}, assets: [{ id: 'x', symbol: 'SOL', name: 'Solana', asset_class: 'CRYPTO', provider_id: 'solana', quantity: 0, avg_price: 0, price: 180, price_updated_at: null, price_source: 'MANUAL', target_weight: 0 }] },
      [],
      'MANUAL',
    );
    expect(analyzePool(withAsset, withAsset.pools[0]).priceA).toBe(180);
  });
});
