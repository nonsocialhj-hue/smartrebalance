import { describe, expect, it } from 'vitest';
import { createEmptyState } from '../data/seed';
import { applyBuy, applyCashMovement, setPrices } from './portfolio';
import { summarize } from './rebalance';

const now = () => new Date().toISOString();

/** Carteira do usuário (print): BTC com lucro de ~11%, SOL no zero a zero, caixa em 13,9%. */
function userPortfolio() {
  let st = applyCashMovement(createEmptyState(), 'DEPOSIT', 150);
  const btcQty = 0.00284814;
  const solQty = 0.16482611;
  st = applyBuy(st, { newAsset: { symbol: 'BTC', name: 'Bitcoin', provider_id: 'bitcoin', asset_class: 'CRYPTO', target_weight: 0 }, quantity: btcQty, price: 41548.38, funding: 'CASH' });
  st = applyBuy(st, { newAsset: { symbol: 'SOL', name: 'Solana', provider_id: 'solana', asset_class: 'CRYPTO', target_weight: 80 }, quantity: solQty, price: 60.67, funding: 'CASH' });
  const btc = st.assets.find((a) => a.symbol === 'BTC')!.id;
  st = setPrices(st, [{ assetId: btc, price: 46070, at: now() }], 'MANUAL');
  return { st, btc, sol: st.assets.find((a) => a.symbol === 'SOL')!.id };
}

describe('estratégia caixa mínimo (padrão)', () => {
  it('é a estratégia padrão', () => {
    expect(createEmptyState().settings.strategy).toBe('CASH_FLOOR');
  });

  it('caixa abaixo de 20%: sugere vender só o que falta, tirado do lucro do BTC', () => {
    const { st } = userPortfolio();
    const s = summarize(st);
    expect(s.cash.outOfBand).toBe(true);
    const btc = s.suggestions.find((x) => x.symbol === 'BTC')!;
    expect(btc.action).toBe('SELL');
    expect(btc.reason).toBe('CASH');
    const expected = s.totalEquity * 0.2 - st.cash.amount;
    expect(btc.amountUsd).toBeCloseTo(expected, 6);
    expect(btc.amountUsd).toBeLessThanOrEqual(s.positions.find((p) => p.asset.symbol === 'BTC')!.profitUsd + 1e-9);
    expect(s.suggestions.find((x) => x.symbol === 'SOL')!.action).toBe('HOLD');
  });

  it('nunca manda vender no prejuízo para repor caixa', () => {
    const { st, btc } = userPortfolio();
    const down = setPrices(st, [{ assetId: btc, price: 40000, at: now() }], 'MANUAL');
    const s = summarize(down);
    expect(s.suggestions.every((x) => x.action !== 'SELL')).toBe(true);
  });

  it('alta acima do gatilho: vender o lucro inteiro', () => {
    const { st, btc } = userPortfolio();
    const up = setPrices(applyCashMovement(st, 'DEPOSIT', 50), [{ assetId: btc, price: 41548.38 * 1.3, at: now() }], 'MANUAL');
    const sug = summarize(up).suggestions.find((x) => x.symbol === 'BTC')!;
    expect(sug.reason).toBe('PROFIT');
    expect(sug.amountUsd).toBeCloseTo(0.00284814 * 41548.38 * 0.3, 6);
  });

  it('queda abaixo do gatilho: comprar o que a posição perdeu, limitado a 50% do caixa', () => {
    const { st, sol } = userPortfolio();
    const down = setPrices(applyCashMovement(st, 'DEPOSIT', 50), [{ assetId: sol, price: 60.67 * 0.8, at: now() }], 'MANUAL');
    const sug = summarize(down).suggestions.find((x) => x.symbol === 'SOL')!;
    expect(sug.action).toBe('BUY');
    expect(sug.reason).toBe('DIP');
    expect(sug.amountUsd).toBeCloseTo(0.16482611 * 60.67 * 0.2, 6);
  });

  it('depois de comprar na queda, o próximo gatilho é relativo à última compra', () => {
    const { st, sol } = userPortfolio();
    let s2 = setPrices(applyCashMovement(st, 'DEPOSIT', 50), [{ assetId: sol, price: 50, at: now() }], 'MANUAL');
    s2 = applyBuy(s2, { assetId: sol, quantity: 0.04, price: 50, funding: 'CASH' });
    const p = summarize(s2).positions.find((x) => x.asset.symbol === 'SOL')!;
    expect(p.dipRef).toBe(50);
    expect(summarize(s2).suggestions.find((x) => x.symbol === 'SOL')!.action).toBe('HOLD');
  });
});
