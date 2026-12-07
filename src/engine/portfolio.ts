import type { Asset, AssetClass, PortfolioState, PriceSource, Suggestion, Transaction, TransactionOrigin } from '../types';
import { usd, uid } from '../utils/format';
import { replay } from './ledger';

/**
 * Operações sobre a carteira — funções puras que recebem o estado e devolvem
 * um novo estado. Lançam Error (mensagem em PT-BR) quando a operação é inválida.
 */

const EPS = 1e-9;

export interface NewAssetMeta {
  symbol: string;
  name: string;
  provider_id: string;
  asset_class: AssetClass;
  target_weight: number;
}

export interface BuyInput {
  assetId?: string; // ativo existente
  newAsset?: NewAssetMeta; // ou ticker novo
  quantity: number;
  price: number;
  funding: 'CASH' | 'DEPOSIT';
  origin?: TransactionOrigin;
  date?: string;
  note?: string;
}

export interface SellInput {
  assetId: string;
  quantity: number;
  price: number;
  destination: 'CASH' | 'WITHDRAW';
  origin?: TransactionOrigin;
  date?: string;
  note?: string;
}

function tx(partial: Omit<Transaction, 'id' | 'date'> & { date?: string }): Transaction {
  return { ...partial, id: uid('tx'), date: partial.date ?? new Date().toISOString() };
}

export function applyBuy(state: PortfolioState, input: BuyInput): PortfolioState {
  const { quantity, price } = input;
  if (!(quantity > 0)) throw new Error('Informe uma quantidade maior que zero.');
  if (!(price > 0)) throw new Error('Informe um preço unitário maior que zero.');
  const total = quantity * price;
  const date = input.date ?? new Date().toISOString();

  const assets = [...state.assets];
  let asset: Asset | undefined = input.assetId ? assets.find((a) => a.id === input.assetId) : undefined;
  if (!asset) {
    const meta = input.newAsset;
    if (!meta || !meta.symbol.trim()) throw new Error('Escolha um ativo ou informe o ticker do novo ativo.');
    const symbol = meta.symbol.trim().toUpperCase();
    asset = assets.find((a) => a.symbol === symbol);
    if (!asset) {
      asset = {
        id: uid('asset'),
        symbol,
        name: meta.name.trim() || symbol,
        asset_class: meta.asset_class,
        provider_id: meta.provider_id.trim() || symbol.toLowerCase(),
        quantity: 0,
        avg_price: 0,
        price,
        price_updated_at: date,
        price_source: 'TRADE' as PriceSource,
        target_weight: Math.max(0, meta.target_weight),
      };
      assets.push(asset);
    }
  }
  // Ativo sem cotação recebe o preço da compra como referência.
  const withPrice = assets.map((a) =>
    a.id === asset!.id && a.price <= EPS ? { ...a, price, price_updated_at: date, price_source: 'TRADE' as PriceSource } : a,
  );

  if (input.funding === 'CASH' && total > state.cash.amount + 0.005 && date >= (state.transactions[0]?.date ?? '')) {
    throw new Error(`Caixa insuficiente: a compra custa ${usd(total)} e o caixa tem ${usd(state.cash.amount)}.`);
  }

  const buy = tx({
    date,
    type: 'BUY',
    origin: input.origin ?? 'MANUAL',
    asset_symbol: asset.symbol,
    quantity,
    price,
    total_usd: total,
    realized_pnl: null,
    note: input.note,
  });
  const added: Transaction[] = [buy];
  if (input.funding === 'DEPOSIT') {
    added.push(
      tx({
        date,
        type: 'DEPOSIT',
        origin: input.origin ?? 'MANUAL',
        asset_symbol: null,
        quantity: null,
        price: null,
        total_usd: total,
        realized_pnl: null,
        note: `Novo aporte para compra de ${asset.symbol}`,
        linked_id: buy.id,
      }),
    );
  }
  // Mais recente primeiro: [compra, aporte] => o aporte é processado antes da compra.
  return replay({ ...state, assets: withPrice, transactions: [...added, ...state.transactions] });
}

export function applySell(state: PortfolioState, input: SellInput): PortfolioState {
  const asset = state.assets.find((a) => a.id === input.assetId);
  if (!asset) throw new Error('Ativo não encontrado.');
  if (!(input.quantity > 0)) throw new Error('Informe uma quantidade maior que zero.');
  if (!(input.price > 0)) throw new Error('Informe um preço unitário maior que zero.');
  const date = input.date ?? new Date().toISOString();
  if (input.quantity > asset.quantity * (1 + 1e-9) + EPS && date >= (state.transactions[0]?.date ?? '')) {
    throw new Error(`Você tem apenas ${asset.quantity} ${asset.symbol}.`);
  }
  const quantity = input.quantity > asset.quantity && asset.quantity > 0 && input.quantity - asset.quantity < 1e-9 ? asset.quantity : input.quantity;
  const total = quantity * input.price;
  const sellTx = tx({
    date,
    type: 'SELL',
    origin: input.origin ?? 'MANUAL',
    asset_symbol: asset.symbol,
    quantity,
    price: input.price,
    total_usd: total,
    realized_pnl: null,
    note: input.note,
  });
  const added: Transaction[] = [];
  if (input.destination === 'WITHDRAW') {
    added.push(
      tx({
        date,
        type: 'WITHDRAWAL',
        origin: 'MANUAL',
        asset_symbol: null,
        quantity: null,
        price: null,
        total_usd: total,
        realized_pnl: null,
        note: `Retirada do valor da venda de ${asset.symbol}`,
        linked_id: sellTx.id,
      }),
    );
  }
  added.push(sellTx);
  return replay({ ...state, transactions: [...added, ...state.transactions] });
}

export function applyCashMovement(
  state: PortfolioState,
  kind: 'DEPOSIT' | 'WITHDRAWAL',
  amount: number,
  note?: string,
  date?: string,
): PortfolioState {
  if (!(amount > 0)) throw new Error('Informe um valor maior que zero.');
  return replay({
    ...state,
    transactions: [
      tx({
        date,
        type: kind,
        origin: 'MANUAL',
        asset_symbol: null,
        quantity: null,
        price: null,
        total_usd: amount,
        realized_pnl: null,
        note,
      }),
      ...state.transactions,
    ],
  });
}

/** Executa uma sugestão do motor ao preço atual, registrando como operação de rebalanceamento. */
export function applySuggestion(state: PortfolioState, s: Suggestion): PortfolioState {
  if (s.action === 'HOLD' || s.amountUsd <= 0) return state;
  const asset = state.assets.find((a) => a.id === s.assetId);
  if (!asset) throw new Error('Ativo não encontrado.');
  const quantity = s.amountUsd / asset.price;
  if (s.action === 'SELL') {
    return applySell(state, {
      assetId: asset.id,
      quantity: Math.min(quantity, asset.quantity),
      price: asset.price,
      destination: 'CASH',
      origin: 'REBALANCE',
      note: `Rebalanceamento: ${asset.symbol} acima do alvo`,
    });
  }
  // Compra: arredonda para não estourar o caixa por centavos.
  const affordable = Math.min(s.amountUsd, state.cash.amount);
  if (affordable <= 0) throw new Error('Sem caixa disponível para esta compra.');
  return applyBuy(state, {
    assetId: asset.id,
    quantity: affordable / asset.price,
    price: asset.price,
    funding: 'CASH',
    origin: 'REBALANCE',
    note: `Rebalanceamento: ${asset.symbol} abaixo do alvo`,
  });
}

/** Aplica todas as sugestões acionáveis: vendas primeiro (geram caixa), depois compras. */
export function applyAllSuggestions(state: PortfolioState, suggestions: Suggestion[]): PortfolioState {
  const ordered = [
    ...suggestions.filter((s) => s.action === 'SELL' && s.amountUsd > 0),
    ...suggestions.filter((s) => s.action === 'BUY' && s.amountUsd > 0),
  ];
  return ordered.reduce((st, s) => applySuggestion(st, s), state);
}

// ---------- Preços ----------

export function setPrices(
  state: PortfolioState,
  updates: { assetId: string; price: number; at: string }[],
  source: PriceSource,
): PortfolioState {
  const map = new Map(updates.map((u) => [u.assetId, u]));
  return {
    ...state,
    assets: state.assets.map((a) => {
      const u = map.get(a.id);
      return u && u.price > 0 ? { ...a, price: u.price, price_updated_at: u.at, price_source: source } : a;
    }),
  };
}

/** Cotações de tokens que só aparecem em pools. */
export function setTokenPrices(state: PortfolioState, updates: { providerId: string; price: number; at: string }[], source: PriceSource): PortfolioState {
  const tokenPrices = { ...(state.tokenPrices ?? {}) };
  for (const u of updates) if (u.price > 0) tokenPrices[u.providerId.toLowerCase()] = { price: u.price, updated_at: u.at, source };
  return { ...state, tokenPrices };
}

/** Aplica variação % no preço de um ativo (ou de todos), guardando os preços originais para desfazer. */
export function simulateChange(state: PortfolioState, assetIds: string[], changePct: number): PortfolioState {
  const snapshot = state.simulation ?? {
    started_at: new Date().toISOString(),
    prices: Object.fromEntries(
      state.assets.map((a) => [a.id, { price: a.price, source: a.price_source, updated_at: a.price_updated_at }]),
    ),
  };
  const now = new Date().toISOString();
  const ids = new Set(assetIds);
  return {
    ...state,
    simulation: snapshot,
    assets: state.assets.map((a) =>
      ids.has(a.id)
        ? { ...a, price: Math.max(1e-8, a.price * (1 + changePct / 100)), price_updated_at: now, price_source: 'SIMULATION' }
        : a,
    ),
  };
}

export function undoSimulation(state: PortfolioState): PortfolioState {
  if (!state.simulation) return state;
  const snap = state.simulation.prices;
  return {
    ...state,
    simulation: null,
    assets: state.assets.map((a) => {
      const s = snap[a.id];
      return s ? { ...a, price: s.price, price_source: s.source, price_updated_at: s.updated_at } : a;
    }),
  };
}
