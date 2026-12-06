import type { CashAnalysis, PortfolioState, PositionAnalysis, Suggestion } from '../types';
import { pct, price as fmtPrice, qty as fmtQty, usd } from '../utils/format';
import { mkSuggestion } from './rebalance';

/**
 * Estratégia "Caixa mínimo" — sem meta por moeda.
 *
 *  1. Realizar lucro: quando um ativo sobe X% acima da referência (preço médio ou última
 *     venda), vender só o que subiu. O valor investido continua aplicado.
 *  2. Repor o caixa mínimo: se o caixa ficar abaixo do mínimo (ex.: 20%), vender parte do
 *     LUCRO dos ativos que estão no positivo. Nunca sugere vender no prejuízo.
 *  3. Comprar na queda: quando um ativo cai Y% abaixo da referência (preço médio ou última
 *     compra), comprar o valor que a posição perdeu, usando no máximo Z% do caixa por compra.
 */

const EPS = 1e-9;

export function analyzeCashFloor(state: PortfolioState, total: number): CashAnalysis {
  const { cash, settings } = state;
  const floor = settings.cashTarget;
  const currentWeight = total > EPS ? (cash.amount / total) * 100 : 0;
  const targetValue = total * (floor / 100);
  const diffUsd = cash.amount - targetValue;
  const below = total > EPS && diffUsd < -Math.max(0.01, settings.minTradeUsd / 10);
  let message: string;
  if (total <= EPS) message = 'Carteira vazia. Registre seu caixa e suas compras para começar.';
  else if (below)
    message = `Caixa em ${pct(currentWeight)}, abaixo do mínimo de ${pct(floor, { digits: 0 })}. Faltam ${usd(-diffUsd)}: o app sugere vender parte do lucro para repor.`;
  else
    message = `Caixa em ${pct(currentWeight)}: ${usd(Math.max(0, diffUsd))} acima do mínimo de ${pct(floor, { digits: 0 })}, prontos para comprar nas quedas.`;
  return {
    amount: cash.amount,
    currentWeight,
    targetWeight: floor,
    targetValue,
    deviation: currentWeight - floor,
    diffUsd,
    outOfBand: below,
    message,
  };
}

export function buildCashFloorSuggestions(state: PortfolioState, total: number, positions: PositionAnalysis[]): Suggestion[] {
  const { settings, cash } = state;
  const minT = settings.minTradeUsd;
  const tp = settings.takeProfitPct;
  const dip = settings.buyDipPct;
  const out = new Map<string, Suggestion>();
  const live = positions.filter((p) => p.asset.quantity > EPS && p.asset.price > EPS);

  // 1) Realizar lucro
  let sells = 0;
  for (const p of live) {
    if (p.profitRef <= EPS || p.gainSinceRef + EPS < tp || p.profitUsd < minT) continue;
    const ref = p.asset.last_sell_price && p.asset.last_sell_price >= p.asset.avg_price ? 'da sua última venda' : 'do seu preço médio';
    sells += p.profitUsd;
    out.set(
      p.asset.id,
      mkSuggestion(
        p,
        'SELL',
        p.profitUsd,
        p.profitUsd,
        false,
        `${p.asset.symbol} subiu ${pct(p.gainSinceRef)} acima ${ref} (${fmtPrice(p.profitRef)}). Vender só o que subiu embolsa o lucro e mantém o valor investido.`,
        'PROFIT',
      ),
    );
  }

  // 2) Repor o caixa mínimo com lucro (nunca com prejuízo)
  const floorValue = total * (settings.cashTarget / 100);
  let shortfall = floorValue - (cash.amount + sells);
  if (total > EPS && shortfall >= Math.max(0.01, minT / 10)) {
    const winners = live.filter((p) => !out.has(p.asset.id) && p.profitUsd > EPS).sort((a, b) => b.gainSinceRef - a.gainSinceRef);
    for (const p of winners) {
      if (shortfall <= EPS) break;
      const amount = Math.min(p.profitUsd, shortfall);
      if (amount < Math.min(minT, shortfall) - EPS) continue;
      shortfall -= amount;
      sells += amount;
      out.set(
        p.asset.id,
        mkSuggestion(
          p,
          'SELL',
          amount,
          amount,
          false,
          `O caixa está abaixo do mínimo de ${pct(settings.cashTarget, { digits: 0 })}. ${p.asset.symbol} está ${pct(p.gainSinceRef, { signed: true })} acima do preço médio: vender ${usd(amount)} do lucro repõe o caixa sem mexer no valor investido.`,
          'CASH',
        ),
      );
    }
  }

  // 3) Comprar na queda, com o caixa (inclusive a reserva — ela existe para isso)
  let available = Math.max(0, cash.amount + sells);
  const losers = live.filter((p) => !out.has(p.asset.id) && p.dipRef > EPS && p.changeSinceDipRef - EPS <= -dip).sort((a, b) => a.changeSinceDipRef - b.changeSinceDipRef);
  for (const p of losers) {
    const ideal = p.dipUsd;
    const cap = available * (settings.maxCashPerBuyPct / 100);
    const amount = Math.min(ideal, cap);
    const ref = p.asset.last_buy_price && p.asset.last_buy_price < p.asset.avg_price ? 'da sua última compra' : 'do seu preço médio';
    const head = `${p.asset.symbol} caiu ${pct(-p.changeSinceDipRef)} abaixo ${ref} (${fmtPrice(p.dipRef)}).`;
    if (amount < minT || ideal < minT) {
      if (ideal >= minT) {
        out.set(p.asset.id, mkSuggestion(p, 'BUY', 0, ideal, true, `${head} Comprar ${usd(ideal)} reporia a posição, mas não há caixa disponível. Faça um aporte ou aguarde vender lucro.`, 'DIP'));
      }
      continue;
    }
    available -= amount;
    const limited = amount < ideal - 0.005;
    out.set(
      p.asset.id,
      mkSuggestion(
        p,
        'BUY',
        amount,
        ideal,
        limited,
        `${head} Comprar ${usd(amount)} aproveita a queda e baixa seu preço médio.${
          limited ? ` Limitado a ${pct(settings.maxCashPerBuyPct, { digits: 0 })} do caixa por compra (o ideal seria ${usd(ideal)}).` : ''
        }`,
        'DIP',
      ),
    );
  }

  // 4) O resto: sem ação, mostra os gatilhos
  return positions.map((p) => {
    const s = out.get(p.asset.id);
    if (s) return s;
    if (p.asset.quantity <= EPS) return mkSuggestion(p, 'HOLD', 0, 0, false, `Sem posição em ${p.asset.symbol}.`);
    if (p.asset.price <= EPS) return mkSuggestion(p, 'HOLD', 0, 0, false, `${p.asset.symbol} sem cotação. Atualize o preço.`);
    const sellAt = p.profitRef * (1 + tp / 100);
    const buyAt = p.dipRef * (1 - dip / 100);
    return mkSuggestion(
      p,
      'HOLD',
      0,
      0,
      false,
      `Aguardar. Vender lucro a partir de ${fmtPrice(sellAt)} · comprar mais a partir de ${fmtPrice(buyAt)} (≈ ${fmtQty(p.asset.quantity)} ${p.asset.symbol} hoje).`,
    );
  });
}
