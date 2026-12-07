import { describe, expect, it } from 'vitest';
import { createSampleState } from '../data/seed';
import { adjustCash, adjustPosition, deleteTransaction, editTransaction, reconcile, replay } from './ledger';
import { applyBuy, applySell } from './portfolio';
import { summarize } from './rebalance';

describe('livro-razão', () => {
  it('replay dos dados de exemplo reproduz o estado', () => {
    const st = createSampleState();
    const r = replay(st);
    expect(r.cash.amount).toBeCloseTo(st.cash.amount, 6);
    for (const a of st.assets) {
      const b = r.assets.find((x) => x.symbol === a.symbol)!;
      expect(b.quantity).toBeCloseTo(a.quantity, 10);
      expect(b.avg_price).toBeCloseTo(a.avg_price, 6);
    }
    expect(reconcile(st).transactions.length).toBe(st.transactions.length);
  });

  it('ajuste de caixa fixa o saldo real e conta como aporte da diferença', () => {
    const before = createSampleState();
    const st = adjustCash(before, 2750);
    expect(st.cash.amount).toBe(2750);
    expect(summarize(st).netContributions).toBeCloseTo(summarize(before).netContributions + (2750 - before.cash.amount), 6);
  });

  it('editar o preço de uma compra antiga recalcula PM e caixa', () => {
    const st = createSampleState();
    const buy = st.transactions.find((t) => t.type === 'BUY' && t.asset_symbol === 'SOL')!;
    const next = editTransaction(st, buy.id, { price: 150 });
    const sol = next.assets.find((a) => a.symbol === 'SOL')!;
    expect(sol.avg_price).toBe(150);
    expect(next.cash.amount).toBeCloseTo(st.cash.amount - (150 - 140) * buy.quantity!, 6);
  });

  it('edição que deixa o caixa negativo é recusada', () => {
    const st = createSampleState();
    const buy = st.transactions.find((t) => t.type === 'BUY' && t.asset_symbol === 'BTC')!;
    expect(() => editTransaction(st, buy.id, { price: 200000 })).toThrow(/Caixa insuficiente/);
  });

  it('excluir compra com novo aporte remove o aporte vinculado', () => {
    const st = createSampleState();
    const eth = st.assets.find((a) => a.symbol === 'ETH')!;
    const bought = applyBuy(st, { assetId: eth.id, quantity: 1, price: 3000, funding: 'DEPOSIT' });
    const id = bought.transactions.find((t) => t.type === 'BUY' && t.price === 3000)!.id;
    const back = deleteTransaction(bought, id);
    expect(back.transactions.length).toBe(st.transactions.length);
    expect(back.cash.amount).toBeCloseTo(st.cash.amount, 6);
    expect(back.assets.find((a) => a.symbol === 'ETH')!.quantity).toBeCloseTo(eth.quantity, 10);
  });

  it('compra retroativa entra na ordem certa e venda calcula lucro com o PM da época', () => {
    let st = createSampleState();
    const sol = st.assets.find((a) => a.symbol === 'SOL')!;
    st = applySell(st, { assetId: sol.id, quantity: 2, price: 200, destination: 'CASH' });
    const sell = st.transactions.find((t) => t.type === 'SELL')!;
    expect(sell.realized_pnl).toBeCloseTo(120, 6);
    const old = new Date(Date.now() - 40 * 86_400_000).toISOString();
    st = applyBuy(st, { assetId: sol.id, quantity: 1, price: 100, funding: 'CASH', date: old });
    const sell2 = st.transactions.find((t) => t.type === 'SELL')!;
    const newAvg = (sol.quantity * 140 + 100) / (sol.quantity + 1);
    expect(sell2.realized_pnl).toBeCloseTo((200 - newAvg) * 2, 6);
  });

  it('ajuste de posição fixa quantidade e PM', () => {
    const st = createSampleState();
    const link = st.assets.find((a) => a.symbol === 'LINK')!;
    const next = adjustPosition(st, link.id, 60, 21);
    const l2 = next.assets.find((a) => a.symbol === 'LINK')!;
    expect(l2.quantity).toBe(60);
    expect(l2.avg_price).toBe(21);
    expect(next.cash.amount).toBeCloseTo(st.cash.amount, 6);
  });

  it('reconcile cria saldos de abertura quando o histórico não explica o estado', () => {
    const st = { ...createSampleState(), transactions: [] };
    const r = reconcile(st);
    expect(r.cash.amount).toBeCloseTo(st.cash.amount, 6);
    expect(r.assets.find((a) => a.symbol === 'BTC')!.quantity).toBeCloseTo(st.assets[0].quantity, 10);
  });
});
