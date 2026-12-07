import type { Asset, Pool, PortfolioState, Transaction } from '../types';
import { liquidityForValue } from './poolMath';
import { dateTime, qty as fmtQty, usd, uid } from '../utils/format';

/**
 * Livro-razão: o histórico de transações é a fonte da verdade.
 * `replay` refaz, em ordem cronológica, o caixa, a quantidade, o preço médio (PM)
 * e o lucro realizado de cada ativo. Assim, editar ou excluir qualquer transação
 * antiga (preço, quantidade, data) recalcula a carteira inteira de forma consistente.
 */

const EPS = 1e-9;
const CASH_EPS = 0.005;

interface Pos {
  qty: number;
  avg: number;
}

/** Ordena do mais antigo para o mais recente. Empate de data: mantém a ordem de inserção. */
function chronological(txs: Transaction[]): Transaction[] {
  // `transactions` é guardado do mais recente para o mais antigo.
  return txs
    .map((t, i) => ({ t, i }))
    .sort((a, b) => (a.t.date < b.t.date ? -1 : a.t.date > b.t.date ? 1 : b.i - a.i))
    .map((x) => x.t);
}

export function replay(state: PortfolioState, opts: { strict?: boolean } = {}): PortfolioState {
  const strict = opts.strict ?? true;
  const pos = new Map<string, Pos>();
  const lastPrice = new Map<string, number>();
  const lastSell = new Map<string, number>();
  const lastBuy = new Map<string, number>();
  interface PoolAcc {
    L: number;
    holdA: number;
    holdB: number;
    dep: number;
    wd: number;
    feesCash: number;
    feesReinv: number;
    first: string | null;
  }
  const poolDefs = new Map((state.pools ?? []).map((p) => [p.id, p]));
  const pools = new Map<string, PoolAcc>();
  const getPool = (id: string): PoolAcc =>
    pools.get(id) ?? { L: 0, holdA: 0, holdB: 0, dep: 0, wd: 0, feesCash: 0, feesReinv: 0, first: null };
  let cash = 0;
  const out: Transaction[] = [];

  const fail = (t: Transaction, msg: string) => {
    if (strict) throw new Error(`${msg} (transação de ${dateTime(t.date)}).`);
  };
  const get = (sym: string) => pos.get(sym) ?? { qty: 0, avg: 0 };

  for (const t0 of chronological(state.transactions)) {
    const t: Transaction = { ...t0 };
    switch (t.type) {
      case 'DEPOSIT':
        cash += t.total_usd;
        break;
      case 'WITHDRAWAL':
        cash -= t.total_usd;
        if (cash < -CASH_EPS) fail(t, `Caixa ficaria negativo (${usd(cash)})`);
        break;
      case 'BUY': {
        const sym = t.asset_symbol ?? '';
        const q = t.quantity ?? 0;
        const p = t.price ?? 0;
        const cur = get(sym);
        const nq = cur.qty + q;
        const total = q * p;
        pos.set(sym, { qty: nq, avg: nq > EPS ? (cur.qty * cur.avg + total) / nq : cur.avg });
        if (cur.qty <= EPS) lastSell.delete(sym); // recomeçou a posição: referência volta ao PM
        lastBuy.set(sym, p);
        lastPrice.set(sym, p);
        cash -= total;
        t.total_usd = total;
        if (cash < -CASH_EPS) fail(t, `Caixa insuficiente para comprar ${sym}: faltariam ${usd(-cash)}`);
        break;
      }
      case 'SELL': {
        const sym = t.asset_symbol ?? '';
        const q = t.quantity ?? 0;
        const p = t.price ?? 0;
        const cur = get(sym);
        if (q > cur.qty * (1 + 1e-9) + EPS) fail(t, `Venda de ${fmtQty(q)} ${sym} maior que a posição de ${fmtQty(cur.qty)}`);
        const sold = Math.min(q, cur.qty);
        const rest = cur.qty - sold;
        pos.set(sym, { qty: rest < 1e-12 ? 0 : rest, avg: cur.avg });
        lastPrice.set(sym, p);
        cash += q * p;
        t.total_usd = q * p;
        t.realized_pnl = (p - cur.avg) * sold;
        lastSell.set(sym, p);
        break;
      }
      case 'ADJUST_CASH': {
        t.contribution_delta = t.total_usd - cash;
        cash = t.total_usd;
        break;
      }
      case 'ADJUST_POSITION': {
        const sym = t.asset_symbol ?? '';
        const cur = get(sym);
        const q = Math.max(0, t.quantity ?? 0);
        const p = Math.max(0, t.price ?? 0);
        t.total_usd = q * p;
        t.contribution_delta = q * p - cur.qty * cur.avg;
        pos.set(sym, { qty: q, avg: q > EPS ? p : cur.avg });
        if (p > 0) lastPrice.set(sym, p);
        break;
      }
      case 'POOL_DEPOSIT':
      case 'POOL_WITHDRAW':
      case 'POOL_FEES':
      case 'POOL_SYNC': {
        const def = t.pool_id ? poolDefs.get(t.pool_id) : undefined;
        const a = Math.max(0, t.amount_a ?? 0);
        const b = Math.max(0, t.amount_b ?? 0);
        const pa = Math.max(0, t.price_a ?? 0);
        const pb = Math.max(0, t.price_b ?? 0);
        const total = a * pa + b * pb;
        if (t.type !== 'POOL_WITHDRAW') t.total_usd = total;
        if (!def) break; // pool excluída: evento ignorado
        const acc = { ...getPool(def.id) };
        if (t.type === 'POOL_DEPOSIT') {
          acc.L += liquidityForValue(total, pa, pb, def.range_lower, def.range_upper);
          acc.holdA += a;
          acc.holdB += b;
          acc.dep += total;
          acc.first = acc.first ?? t.date;
          cash -= total;
          if (cash < -CASH_EPS) fail(t, `Caixa insuficiente para depositar na pool: faltariam ${usd(-cash)}`);
        } else if (t.type === 'POOL_WITHDRAW') {
          const k = Math.min(100, Math.max(0, t.pct ?? 100)) / 100;
          acc.L *= 1 - k;
          acc.holdA *= 1 - k;
          acc.holdB *= 1 - k;
          t.total_usd = total;
          acc.wd += total;
          cash += total;
        } else if (t.type === 'POOL_FEES') {
          if (t.flow === 'REINVEST') {
            acc.L += liquidityForValue(total, pa, pb, def.range_lower, def.range_upper);
            acc.feesReinv += total;
          } else {
            acc.feesCash += total;
            cash += total;
          }
        } else {
          // POOL_SYNC: calibra a liquidez com as quantidades reais vistas na DEX.
          acc.L = liquidityForValue(total, pa, pb, def.range_lower, def.range_upper);
        }
        pools.set(def.id, acc);
        break;
      }
    }
    out.push(t);
  }

  const known = new Set(state.assets.map((a) => a.symbol));
  const assets: Asset[] = state.assets.map((a) => {
    const p = pos.get(a.symbol);
    return { ...a, quantity: p?.qty ?? 0, avg_price: p?.avg ?? 0, last_sell_price: lastSell.get(a.symbol) ?? null, last_buy_price: lastBuy.get(a.symbol) ?? null };
  });
  // Ticker que aparece no histórico mas não existe na lista (ex.: backup editado à mão).
  for (const [sym, p] of pos) {
    if (known.has(sym) || !sym) continue;
    const price = lastPrice.get(sym) ?? p.avg;
    assets.push({
      id: uid('asset'),
      symbol: sym,
      name: sym,
      asset_class: 'CRYPTO',
      provider_id: sym.toLowerCase(),
      quantity: p.qty,
      avg_price: p.avg,
      price,
      price_updated_at: null,
      price_source: 'TRADE',
      target_weight: 0,
    });
  }

  const poolsOut: Pool[] = (state.pools ?? []).map((p) => {
    const acc = getPool(p.id);
    return {
      ...p,
      liquidity: acc.L,
      hold_a: acc.holdA,
      hold_b: acc.holdB,
      deposited_usd: acc.dep,
      withdrawn_usd: acc.wd,
      fees_collected_usd: acc.feesCash,
      fees_reinvested_usd: acc.feesReinv,
      first_deposit_at: acc.first,
    };
  });

  return {
    ...state,
    assets,
    pools: poolsOut,
    cash: { ...state.cash, amount: Math.abs(cash) < 1e-9 ? 0 : cash },
    transactions: out.reverse(),
  };
}

/**
 * Garante que o histórico explica o estado atual. Se não explicar (backup antigo,
 * importação parcial), acrescenta ajustes de saldo/posição datados de agora com os
 * valores atuais — nada é perdido e as próximas edições passam a ser consistentes.
 */
export function reconcile(state: PortfolioState): PortfolioState {
  const r = replay(state, { strict: false });
  const now = new Date().toISOString();
  const extra: Transaction[] = [];
  for (const a of state.assets) {
    const b = r.assets.find((x) => x.symbol === a.symbol);
    const bq = b?.quantity ?? 0;
    const ba = b?.avg_price ?? 0;
    const qOk = Math.abs(bq - a.quantity) <= 1e-9 * Math.max(1, a.quantity);
    const aOk = a.quantity <= EPS || Math.abs(ba - a.avg_price) <= 1e-6 * Math.max(1, a.avg_price);
    if (!qOk || !aOk) {
      extra.push({
        id: uid('tx'),
        date: now,
        type: 'ADJUST_POSITION',
        origin: 'MANUAL',
        asset_symbol: a.symbol,
        quantity: a.quantity,
        price: a.avg_price,
        total_usd: a.quantity * a.avg_price,
        realized_pnl: null,
        note: 'Saldo de abertura (conciliação automática)',
      });
    }
  }
  if (Math.abs(r.cash.amount - state.cash.amount) > CASH_EPS) {
    extra.push({
      id: uid('tx'),
      date: now,
      type: 'ADJUST_CASH',
      origin: 'MANUAL',
      asset_symbol: null,
      quantity: null,
      price: null,
      total_usd: state.cash.amount,
      realized_pnl: null,
      note: 'Saldo de abertura (conciliação automática)',
    });
  }
  if (extra.length === 0) return r;
  return replay({ ...state, transactions: [...extra, ...state.transactions] }, { strict: false });
}

// ---------- Edição do histórico ----------

export interface TransactionPatch {
  date?: string;
  quantity?: number;
  price?: number;
  total_usd?: number;
  note?: string;
  amount_a?: number;
  amount_b?: number;
  price_a?: number;
  price_b?: number;
  pct?: number;
}

export function editTransaction(state: PortfolioState, id: string, patch: TransactionPatch): PortfolioState {
  const t = state.transactions.find((x) => x.id === id);
  if (!t) throw new Error('Transação não encontrada.');
  if (patch.quantity !== undefined && !(patch.quantity >= 0)) throw new Error('Quantidade inválida.');
  if (patch.price !== undefined && !(patch.price > 0) && t.type !== 'ADJUST_POSITION') throw new Error('Preço deve ser maior que zero.');
  if (patch.total_usd !== undefined && !(patch.total_usd >= 0)) throw new Error('Valor inválido.');
  if ((t.type === 'BUY' || t.type === 'SELL') && patch.quantity === 0) throw new Error('Quantidade deve ser maior que zero.');

  const updated: Transaction = { ...t, ...patch };
  if (t.type === 'BUY' || t.type === 'SELL') updated.total_usd = (updated.quantity ?? 0) * (updated.price ?? 0);

  const transactions = state.transactions.map((x) => {
    if (x.id === id) return updated;
    // Aporte vinculado a uma compra "Novo aporte": acompanha valor e data da compra.
    if (x.linked_id === id && (t.type === 'BUY' || t.type === 'SELL' || t.type === 'POOL_DEPOSIT' || t.type === 'POOL_WITHDRAW')) {
      const tot = t.type === 'BUY' || t.type === 'SELL' ? updated.total_usd : (updated.amount_a ?? 0) * (updated.price_a ?? 0) + (updated.amount_b ?? 0) * (updated.price_b ?? 0);
      return { ...x, total_usd: tot, date: updated.date };
    }
    return x;
  });
  return replay({ ...state, transactions });
}

export function deleteTransaction(state: PortfolioState, id: string): PortfolioState {
  const t = state.transactions.find((x) => x.id === id);
  if (!t) throw new Error('Transação não encontrada.');
  const transactions = state.transactions.filter((x) => x.id !== id && x.linked_id !== id);
  return replay({ ...state, transactions });
}

export function adjustCash(state: PortfolioState, balance: number, date?: string, note?: string): PortfolioState {
  if (!(balance >= 0)) throw new Error('Informe um saldo igual ou maior que zero.');
  const tx: Transaction = {
    id: uid('tx'),
    date: date ?? new Date().toISOString(),
    type: 'ADJUST_CASH',
    origin: 'MANUAL',
    asset_symbol: null,
    quantity: null,
    price: null,
    total_usd: balance,
    realized_pnl: null,
    note: note || 'Saldo real conferido',
  };
  return replay({ ...state, transactions: [tx, ...state.transactions] });
}

export function adjustPosition(state: PortfolioState, assetId: string, quantity: number, avgPrice: number, date?: string, note?: string): PortfolioState {
  const asset = state.assets.find((a) => a.id === assetId);
  if (!asset) throw new Error('Ativo não encontrado.');
  if (!(quantity >= 0)) throw new Error('Quantidade inválida.');
  if (quantity > 0 && !(avgPrice > 0)) throw new Error('Informe o preço médio.');
  const tx: Transaction = {
    id: uid('tx'),
    date: date ?? new Date().toISOString(),
    type: 'ADJUST_POSITION',
    origin: 'MANUAL',
    asset_symbol: asset.symbol,
    quantity,
    price: avgPrice,
    total_usd: quantity * avgPrice,
    realized_pnl: null,
    note: note || 'Posição conferida na corretora',
  };
  return replay({ ...state, transactions: [tx, ...state.transactions] });
}
