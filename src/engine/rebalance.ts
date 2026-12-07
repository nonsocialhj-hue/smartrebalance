import type {
  Asset,
  PoolAnalysis,
  CashAnalysis,
  PortfolioState,
  PortfolioSummary,
  PositionAnalysis,
  Suggestion,
} from '../types';
import { pct, qty as fmtQty, usd } from '../utils/format';
import { analyzeCashFloor, buildCashFloorSuggestions } from './cashFloor';
import { analyzePools } from './pools';

/**
 * Motor de rebalanceamento — funções puras, sem dependência de UI, de rede
 * ou da classe do ativo. Funciona igual para cripto, ações BR ou US.
 *
 *   Patrimônio Total = Σ(quantidade × preço) + caixa
 *   Valor Alvo       = Patrimônio Total × peso alvo
 *   Diferença (USD)  = Valor Atual − Valor Alvo
 *   |desvio| > banda  →  Diferença > 0: VENDER  |  Diferença < 0: COMPRAR (limitado pelo caixa)
 */

const EPS = 1e-9;

export function positionValue(a: Asset): number {
  return a.quantity * a.price;
}

/**
 * Metas efetivas: se as metas dos ativos não somam (100 − caixa), o motor usa metas
 * proporcionais (ou divididas igualmente, se todas forem zero) para nunca sugerir
 * algo absurdo como "vender tudo" só porque uma meta ficou em 0%.
 */
export function effectiveTargets(assets: Asset[], cashTarget: number): { targets: Map<string, number>; adjusted: boolean } {
  const room = Math.max(0, 100 - cashTarget);
  const sum = assets.reduce((s, a) => s + Math.max(0, a.target_weight), 0);
  const targets = new Map<string, number>();
  const adjusted = assets.length > 0 && Math.abs(sum - room) > 0.01;
  for (const a of assets) {
    const t = !adjusted ? a.target_weight : sum > EPS ? (Math.max(0, a.target_weight) / sum) * room : room / assets.length;
    targets.set(a.id, t);
  }
  return { targets, adjusted };
}

/** Valor das pools abertas (posição + taxas pendentes). */
export function poolsValue(state: PortfolioState, pools: PoolAnalysis[] = analyzePools(state)): number {
  return pools.filter((p) => p.pool.status === 'OPEN').reduce((s, p) => s + p.value + p.feesPending, 0);
}

export function analyzePositions(state: PortfolioState, pools?: PoolAnalysis[]): { total: number; positions: PositionAnalysis[]; adjusted: boolean } {
  const { assets, cash, settings } = state;
  const assetsValue = assets.reduce((s, a) => s + positionValue(a), 0);
  // Na estratégia "caixa mínimo", pools contam como ativo no patrimônio (e na regra dos 20%).
  // Em "metas por moeda", as metas valem só para moedas + caixa; as pools ficam fora do cálculo de pesos.
  const total = assetsValue + cash.amount + (settings.strategy === 'CASH_FLOOR' ? poolsValue(state, pools) : 0);
  const { targets, adjusted } = effectiveTargets(assets, settings.cashTarget);
  const positions = assets.map<PositionAnalysis>((asset) => {
    const value = positionValue(asset);
    const target = targets.get(asset.id) ?? 0;
    const currentWeight = total > EPS ? (value / total) * 100 : 0;
    const targetValue = total * (target / 100);
    const deviation = currentWeight - target;
    const cost = asset.quantity * asset.avg_price;
    const pnl = value - cost;
    const profitRef = Math.max(asset.avg_price, asset.last_sell_price ?? 0);
    const gainSinceRef = profitRef > EPS ? (asset.price / profitRef - 1) * 100 : 0;
    const dipRef = asset.last_buy_price && asset.last_buy_price > 0 ? Math.min(asset.avg_price || asset.last_buy_price, asset.last_buy_price) : asset.avg_price;
    const changeSinceDipRef = dipRef > EPS ? (asset.price / dipRef - 1) * 100 : 0;
    return {
      asset,
      value,
      currentWeight,
      targetWeight: target,
      targetValue,
      deviation,
      diffUsd: value - targetValue,
      outOfBand: total > EPS && Math.abs(deviation) > settings.tolerance + EPS,
      pnl,
      pnlPct: cost > EPS ? (pnl / cost) * 100 : 0,
      profitRef,
      gainSinceRef,
      profitUsd: profitRef > EPS ? Math.max(0, asset.quantity * (asset.price - profitRef)) : 0,
      dipRef,
      changeSinceDipRef,
      dipUsd: dipRef > EPS ? Math.max(0, asset.quantity * (dipRef - asset.price)) : 0,
    };
  });
  return { total, positions, adjusted };
}

export function mkSuggestion(
  p: PositionAnalysis,
  action: Suggestion['action'],
  amountUsd: number,
  idealUsd: number,
  limitedByCash: boolean,
  message: string,
  reason: Suggestion['reason'] = 'REBALANCE',
): Suggestion {
  return {
    assetId: p.asset.id,
    reason,
    symbol: p.asset.symbol,
    action,
    amountUsd,
    quantity: p.asset.price > EPS ? amountUsd / p.asset.price : 0,
    price: p.asset.price,
    idealUsd,
    limitedByCash,
    message,
    analysis: p,
  };
}

export function buildSuggestions(state: PortfolioState, total: number, positions: PositionAnalysis[]): Suggestion[] {
  const { settings, cash } = state;
  const tol = settings.tolerance;
  const minT = settings.minTradeUsd;
  const cashTargetValue = total * (settings.cashTarget / 100);
  // Piso de caixa: nunca sugerir compras que derrubem o caixa abaixo da borda inferior da banda.
  const cashFloor = Math.max(0, total * ((settings.cashTarget - tol) / 100));
  const out = new Map<string, Suggestion>();
  const sym = (p: PositionAnalysis) => p.asset.symbol;
  const w = (v: number) => pct(v);

  // 1) Vendas: posições acima do alvo e fora da banda.
  let sells = 0;
  for (const p of positions) {
    if (!p.outOfBand || p.diffUsd <= minT || p.asset.price <= EPS) continue;
    const amount = Math.min(p.diffUsd, p.value);
    sells += amount;
    const verb = p.asset.price > p.asset.avg_price ? 'subiu e está' : 'está';
    out.set(
      p.asset.id,
      mkSuggestion(
        p,
        'SELL',
        amount,
        amount,
        false,
        `${sym(p)} ${verb} a ${w(p.currentWeight)} (alvo ${w(p.targetWeight)}). Venda ${usd(amount)} (≈ ${fmtQty(
          amount / p.asset.price,
        )} ${sym(p)}) para reforçar o caixa de ${w(settings.cashTarget)} e travar lucro.`,
      ),
    );
  }

  // 2) Compras: posições abaixo do alvo e fora da banda, financiadas pelo caixa livre.
  const buyCands = positions.filter((p) => p.outOfBand && -p.diffUsd > minT && p.asset.price > EPS);
  const idealTotal = buyCands.reduce((s, p) => s - p.diffUsd, 0);
  const budget = Math.max(0, cash.amount + sells - cashFloor);
  const scale = idealTotal > EPS ? Math.min(1, budget / idealTotal) : 0;
  let buys = 0;
  for (const p of buyCands) {
    const ideal = -p.diffUsd;
    const amount = ideal * scale;
    const limited = scale < 1 - 1e-6;
    const verb = p.asset.price < p.asset.avg_price ? 'caiu e está' : 'está';
    const head = `${sym(p)} ${verb} a ${w(p.currentWeight)} (alvo ${w(p.targetWeight)}).`;
    let message: string;
    if (amount < minT) {
      message = `${head} Seria preciso comprar ${usd(ideal)}, mas o caixa já está no piso de ${w(
        Math.max(0, settings.cashTarget - tol),
      )}. Faça um aporte ou aguarde vendas.`;
      out.set(p.asset.id, mkSuggestion(p, 'BUY', 0, ideal, true, message));
      continue;
    }
    buys += amount;
    message = `${head} Compre ${usd(amount)} (≈ ${fmtQty(amount / p.asset.price)} ${sym(p)}) usando o caixa para recompor a posição.`;
    if (limited) message += ` O caixa livre cobre ${usd(amount)} dos ${usd(ideal)} necessários.`;
    out.set(p.asset.id, mkSuggestion(p, 'BUY', amount, ideal, limited, message));
  }

  // 3) Caixa ainda fora da banda após 1 e 2? Ajusta pelos ativos que ficaram dentro da banda.
  const projectedCash = cash.amount + sells - buys;
  const projectedWeight = total > EPS ? (projectedCash / total) * 100 : 0;

  if (total > EPS && projectedWeight < settings.cashTarget - tol - EPS) {
    // Caixa abaixo da meta: aparar quem está acima do alvo.
    const shortfall = cashTargetValue - projectedCash;
    const cands = positions.filter((p) => !out.has(p.asset.id) && p.diffUsd > EPS && p.asset.price > EPS);
    const pool = cands.reduce((s, p) => s + p.diffUsd, 0);
    const k = pool > EPS ? Math.min(1, shortfall / pool) : 0;
    for (const p of cands) {
      const amount = p.diffUsd * k;
      if (amount < minT) continue;
      out.set(
        p.asset.id,
        mkSuggestion(
          p,
          'SELL',
          amount,
          amount,
          false,
          `${sells + buys > 0 ? `Com os demais ajustes, o caixa ficaria em ${w(projectedWeight)}` : `Caixa em ${w(projectedWeight)}`}, abaixo da banda. ${sym(p)} está acima do alvo (${w(p.currentWeight)} vs ${w(
            p.targetWeight,
          )}): venda ${usd(amount)} (≈ ${fmtQty(amount / p.asset.price)} ${sym(p)}) para recompor o caixa de ${w(
            settings.cashTarget,
          )}.`,
          'CASH',
        ),
      );
    }
  } else if (total > EPS && projectedWeight > settings.cashTarget + tol + EPS) {
    // Caixa acima da meta: distribuir o excedente em quem está abaixo do alvo.
    const surplus = projectedCash - cashTargetValue;
    const cands = positions.filter((p) => !out.has(p.asset.id) && p.diffUsd < -EPS && p.asset.price > EPS);
    const pool = cands.reduce((s, p) => s - p.diffUsd, 0);
    const k = pool > EPS ? Math.min(1, surplus / pool) : 0;
    for (const p of cands) {
      const amount = -p.diffUsd * k;
      if (amount < minT) continue;
      out.set(
        p.asset.id,
        mkSuggestion(
          p,
          'BUY',
          amount,
          -p.diffUsd,
          false,
          `${sells + buys > 0 ? `Com os demais ajustes, o caixa ficaria em ${w(projectedWeight)}` : `Caixa em ${w(projectedWeight)}`}, acima da banda. ${sym(p)} está abaixo do alvo (${w(p.currentWeight)} vs ${w(
            p.targetWeight,
          )}): compre ${usd(amount)} (≈ ${fmtQty(amount / p.asset.price)} ${sym(p)}) com o excedente.`,
          'CASH',
        ),
      );
    }
  }

  // 4) Realizar lucro: ativo que subiu X% acima do PM (ou da última venda) e ainda não tem sugestão.
  //    Vender só o que "subiu" embolsa o ganho e reforça o caixa para novas oportunidades.
  if (settings.takeProfitEnabled) {
    for (const p of positions) {
      if (out.has(p.asset.id) || p.asset.quantity <= EPS || p.profitRef <= EPS) continue;
      if (p.gainSinceRef + EPS < settings.takeProfitPct) continue;
      const amount = p.profitUsd;
      if (amount < minT) continue;
      const ref = p.asset.last_sell_price && p.asset.last_sell_price > p.asset.avg_price ? 'da sua última venda' : 'do seu preço médio';
      out.set(
        p.asset.id,
        mkSuggestion(
          p,
          'SELL',
          amount,
          amount,
          false,
          `${sym(p)} subiu ${pct(p.gainSinceRef, { digits: 1 })} acima ${ref} (${usd(p.profitRef)}). Vender ${usd(amount)} embolsa esse ganho e mantém o valor investido.`,
          'PROFIT',
        ),
      );
    }
  }

  // 5) Quem sobrou: dentro da banda.
  return positions.map(
    (p) =>
      out.get(p.asset.id) ??
      mkSuggestion(
        p,
        'HOLD',
        0,
        0,
        false,
        p.asset.price <= EPS
          ? `${sym(p)} sem preço definido. Atualize a cotação para incluir no cálculo.`
          : `Dentro da banda: desvio de ${pct(p.deviation, { signed: true })} (limite ±${w(tol)}). Nenhuma ação.`,
      ),
  );
}

export function analyzeCash(state: PortfolioState, total: number): CashAnalysis {
  const { cash, settings } = state;
  if (settings.strategy === 'CASH_FLOOR') return analyzeCashFloor(state, total);
  const currentWeight = total > EPS ? (cash.amount / total) * 100 : 0;
  const targetValue = total * (settings.cashTarget / 100);
  const deviation = currentWeight - settings.cashTarget;
  const outOfBand = total > EPS && Math.abs(deviation) > settings.tolerance + EPS;
  let message: string;
  if (total <= EPS) message = 'Carteira vazia. Registre um aporte ou uma compra para começar.';
  else if (outOfBand && deviation < 0)
    message = `Caixa em ${pct(currentWeight)}. Venda o excedente dos ativos que estouraram o teto para voltar aos ${pct(
      settings.cashTarget,
    )}.`;
  else if (outOfBand)
    message = `Caixa em ${pct(currentWeight)} (meta ${pct(settings.cashTarget)}). Use o excedente de ${usd(
      cash.amount - targetValue,
    )} para comprar ativos abaixo do alvo.`;
  else
    message = `Caixa em ${pct(currentWeight)}, dentro da banda de ±${pct(settings.tolerance)} em torno da meta de ${pct(
      settings.cashTarget,
    )}.`;
  return {
    amount: cash.amount,
    currentWeight,
    targetWeight: settings.cashTarget,
    targetValue,
    deviation,
    diffUsd: cash.amount - targetValue,
    outOfBand,
    message,
  };
}

export function summarize(state: PortfolioState): PortfolioSummary {
  const pools = analyzePools(state);
  const pv = poolsValue(state, pools);
  const { total, positions, adjusted } = analyzePositions(state, pools);
  const totalEquity = state.assets.reduce((s, a) => s + positionValue(a), 0) + state.cash.amount + pv;
  const assetsValue = totalEquity - state.cash.amount;
  const unrealizedPnl = positions.reduce((s, p) => s + p.pnl, 0);
  const realizedPnl = state.transactions.reduce((s, t) => s + (t.realized_pnl ?? 0), 0);
  const deposits = state.transactions.filter((t) => t.type === 'DEPOSIT').reduce((s, t) => s + t.total_usd, 0);
  const withdrawals = state.transactions.filter((t) => t.type === 'WITHDRAWAL').reduce((s, t) => s + t.total_usd, 0);
  const adjustments = state.transactions.reduce((s, t) => s + (t.contribution_delta ?? 0), 0);
  const netContributions = deposits - withdrawals + adjustments;
  // Resultado geral = patrimônio − capital colocado (inclui pools e taxas). Sem histórico de aportes, usa só as moedas.
  const totalPnl = netContributions > EPS ? totalEquity - netContributions : unrealizedPnl + realizedPnl;
  const base = netContributions > EPS ? netContributions : positions.reduce((s, p) => s + p.asset.quantity * p.asset.avg_price, 0) + state.cash.amount;
  const assetsTargetWeight = state.assets.reduce((s, a) => s + a.target_weight, 0);
  const targetsSum = assetsTargetWeight + state.settings.cashTarget;

  return {
    totalEquity,
    assetsValue,
    assetsWeight: totalEquity > EPS ? (assetsValue / totalEquity) * 100 : 0,
    assetsTargetWeight,
    cash: analyzeCash(state, total),
    unrealizedPnl,
    realizedPnl,
    totalPnl,
    netContributions,
    totalReturnPct: base > EPS ? (totalPnl / base) * 100 : 0,
    positions,
    suggestions: state.settings.strategy === 'CASH_FLOOR' ? buildCashFloorSuggestions(state, total, positions) : buildSuggestions(state, total, positions),
    targetsSum,
    targetsConsistent: state.settings.strategy === 'CASH_FLOOR' || Math.abs(targetsSum - 100) < 0.01,
    usingEffectiveTargets: state.settings.strategy === 'TARGETS' && adjusted,
    pools,
    poolsValue: pv,
  };
}

/**
 * Normaliza os alvos dos ativos para que somem (100 − meta de caixa),
 * preservando a proporção entre eles. Se todos forem zero, divide igualmente.
 */
export function normalizeTargets(assets: Asset[], cashTarget: number): Asset[] {
  const room = Math.max(0, 100 - cashTarget);
  const sum = assets.reduce((s, a) => s + Math.max(0, a.target_weight), 0);
  if (assets.length === 0) return assets;
  const raw = assets.map((a) => (sum > EPS ? (Math.max(0, a.target_weight) / sum) * room : room / assets.length));
  // Arredonda em 2 casas e joga o resíduo no maior para fechar exatamente.
  const rounded = raw.map((v) => Math.round(v * 100) / 100);
  const residual = Math.round((room - rounded.reduce((s, v) => s + v, 0)) * 100) / 100;
  const iMax = rounded.indexOf(Math.max(...rounded));
  rounded[iMax] = Math.round((rounded[iMax] + residual) * 100) / 100;
  return assets.map((a, i) => ({ ...a, target_weight: rounded[i] }));
}
