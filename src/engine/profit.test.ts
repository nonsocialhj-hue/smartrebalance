import { describe, expect, it } from 'vitest';
import type { PortfolioState } from '../types';
const targetsMode = (s: PortfolioState): PortfolioState => ({ ...s, settings: { ...s.settings, strategy: 'TARGETS' } });
import { createEmptyState } from '../data/seed';
import { applyBuy, applyCashMovement, applySell, setPrices } from './portfolio';
import { summarize } from './rebalance';

/** Cenário do usuário: $100, $80 em BTC cadastrado com meta 0% e $20 em caixa. */
function userScenario() {
  let st = applyCashMovement(targetsMode(createEmptyState()), 'DEPOSIT', 100);
  st = applyBuy(st, {
    newAsset: { symbol: 'BTC', name: 'Bitcoin', provider_id: 'bitcoin', asset_class: 'CRYPTO', target_weight: 0 },
    quantity: 80 / 39189.87,
    price: 39189.87,
    funding: 'CASH',
  });
  const id = st.assets[0].id;
  return { st: setPrices(st, [{ assetId: id, price: 43000, at: new Date().toISOString() }], 'MANUAL'), id };
}

describe('metas efetivas e realização de lucro', () => {
  it('meta 0% não manda vender tudo: o motor usa a meta proporcional (80%)', () => {
    const { st } = userScenario();
    const s = summarize(st);
    expect(s.usingEffectiveTargets).toBe(true);
    expect(s.positions[0].targetWeight).toBeCloseTo(80);
    expect(s.suggestions[0].action).toBe('HOLD');
  });

  it('mostra quanto vender para embolsar só o lucro', () => {
    const { st } = userScenario();
    const p = summarize(st).positions[0];
    expect(p.profitUsd).toBeCloseTo(p.pnl, 6);
    expect(p.profitUsd).toBeGreaterThan(7.7);
  });

  it('subida acima do gatilho gera sugestão de realizar lucro', () => {
    const { st, id } = userScenario();
    // Caixa grande para o BTC não estourar a meta e o aviso vir do gatilho de lucro.
    let s2 = applyCashMovement(st, 'DEPOSIT', 0.01);
    s2 = setPrices(s2, [{ assetId: id, price: 39189.87 * 1.25, at: new Date().toISOString() }], 'MANUAL');
    s2 = { ...s2, settings: { ...s2.settings, tolerance: 10 } };
    const sug = summarize(s2).suggestions[0];
    expect(sug.reason).toBe('PROFIT');
    expect(sug.amountUsd).toBeCloseTo((80 / 39189.87) * 39189.87 * 0.25, 4);
  });

  it('depois de vender, a referência passa a ser o preço da venda', () => {
    const { st, id } = userScenario();
    const sold = applySell(st, { assetId: id, quantity: 0.0001, price: 43000, destination: 'CASH' });
    const p = summarize(sold).positions[0];
    expect(p.profitRef).toBe(43000);
    expect(p.profitUsd).toBeCloseTo(0, 9);
  });
});
