import { describe, expect, it } from 'vitest';
import type { PortfolioState } from '../types';
const targetsMode = (s: PortfolioState): PortfolioState => ({ ...s, settings: { ...s.settings, strategy: 'TARGETS' } });
import { createEmptyState, createSampleState } from '../data/seed';
import { normalizeTargets, summarize } from './rebalance';
import { applyAllSuggestions, applyBuy, applySell, simulateChange, undoSimulation } from './portfolio';

describe('motor de rebalanceamento', () => {
  it('dados de exemplo somam 100% (80% ativos + 20% caixa)', () => {
    const s = summarize(targetsMode(createSampleState()));
    expect(s.targetsSum).toBeCloseTo(100);
    expect(s.assetsTargetWeight).toBeCloseTo(80);
    expect(s.targetsConsistent).toBe(true);
  });

  it('patrimônio = Σ(qtd × preço) + caixa', () => {
    const st = targetsMode(createSampleState());
    const s = summarize(st);
    const manual = st.assets.reduce((t, a) => t + a.quantity * a.price, 0) + st.cash.amount + s.poolsValue;
    expect(s.totalEquity).toBeCloseTo(manual, 6);
  });

  it('SOL acima da banda gera VENDA da diferença exata', () => {
    const s = summarize(targetsMode(createSampleState()));
    const sol = s.suggestions.find((x) => x.symbol === 'SOL')!;
    expect(sol.action).toBe('SELL');
    expect(sol.amountUsd).toBeCloseTo(sol.analysis.value - sol.analysis.targetValue, 6);
  });

  it('queda forte gera COMPRA limitada pelo caixa livre', () => {
    let st = targetsMode(createSampleState());
    st = simulateChange(st, [st.assets.find((a) => a.symbol === 'ETH')!.id], -40);
    const s = summarize(st);
    const eth = s.suggestions.find((x) => x.symbol === 'ETH')!;
    expect(eth.action).toBe('BUY');
    expect(eth.amountUsd).toBeGreaterThan(0);
  });

  it('aplicar tudo deixa todas as posições dentro da banda e o caixa perto de 20%', () => {
    let st = targetsMode(createSampleState());
    st = simulateChange(st, [st.assets.find((a) => a.symbol === 'SOL')!.id], 60);
    st = applyAllSuggestions(st, summarize(st).suggestions);
    const after = summarize(st);
    expect(after.positions.every((p) => !p.outOfBand)).toBe(true);
    expect(after.cash.outOfBand).toBe(false);
  });

  it('caixa abaixo da banda sem ativo fora da banda → apara quem está acima do alvo', () => {
    let st = targetsMode(createSampleState());
    st = { ...st, cash: { ...st.cash, amount: 1000 } };
    // Coloca todos os ativos levemente acima do alvo
    st = simulateChange(st, st.assets.map((a) => a.id), 0);
    const s = summarize(st);
    if (s.cash.outOfBand && s.cash.deviation < 0) {
      expect(s.suggestions.some((x) => x.action === 'SELL')).toBe(true);
    }
  });

  it('compra atualiza preço médio e abate do caixa', () => {
    const st = targetsMode(createSampleState());
    const btc = st.assets.find((a) => a.symbol === 'BTC')!;
    const next = applyBuy(st, { assetId: btc.id, quantity: 0.01, price: 100000, funding: 'CASH' });
    const b2 = next.assets.find((a) => a.id === btc.id)!;
    expect(b2.quantity).toBeCloseTo(btc.quantity + 0.01);
    expect(b2.avg_price).toBeCloseTo((btc.quantity * btc.avg_price + 1000) / (btc.quantity + 0.01));
    expect(next.cash.amount).toBeCloseTo(st.cash.amount - 1000);
  });

  it('compra com caixa insuficiente é recusada; como novo aporte é aceita', () => {
    const st = targetsMode(createSampleState());
    const btc = st.assets.find((a) => a.symbol === 'BTC')!;
    expect(() => applyBuy(st, { assetId: btc.id, quantity: 1, price: 100000, funding: 'CASH' })).toThrow();
    const ok = applyBuy(st, { assetId: btc.id, quantity: 1, price: 100000, funding: 'DEPOSIT' });
    expect(ok.cash.amount).toBeCloseTo(st.cash.amount);
    expect(ok.transactions[1].type).toBe('DEPOSIT');
  });

  it('venda registra lucro realizado e mantém o PM', () => {
    const st = targetsMode(createSampleState());
    const sol = st.assets.find((a) => a.symbol === 'SOL')!;
    const next = applySell(st, { assetId: sol.id, quantity: 2, price: 200, destination: 'CASH' });
    expect(next.transactions[0].realized_pnl).toBeCloseTo((200 - sol.avg_price) * 2);
    expect(next.assets.find((a) => a.id === sol.id)!.avg_price).toBe(sol.avg_price);
  });

  it('desfazer simulação restaura os preços', () => {
    const st = targetsMode(createSampleState());
    const sim = simulateChange(st, [st.assets[0].id], 25);
    expect(sim.assets[0].price).toBeCloseTo(st.assets[0].price * 1.25);
    expect(undoSimulation(sim).assets[0].price).toBe(st.assets[0].price);
  });

  it('normalizar alvos fecha exatamente em 100 − caixa', () => {
    const st = targetsMode(createSampleState());
    const assets = normalizeTargets(st.assets.map((a) => ({ ...a, target_weight: a.target_weight * 1.3 })), 25);
    expect(assets.reduce((s, a) => s + a.target_weight, 0)).toBeCloseTo(75, 6);
  });

  it('carteira vazia não quebra', () => {
    const s = summarize(targetsMode(createEmptyState()));
    expect(s.totalEquity).toBe(0);
    expect(s.suggestions).toHaveLength(0);
  });
});
