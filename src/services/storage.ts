import type { PortfolioState } from '../types';
import { DEFAULT_SETTINGS } from '../data/seed';
import { reconcile } from '../engine/ledger';

/**
 * Contrato de persistência. Hoje: localStorage.
 * Amanhã: troque por uma implementação que chama sua API/banco (mesma interface),
 * e o restante do app não muda.
 */
export interface StorageService {
  load(): PortfolioState | null;
  save(state: PortfolioState): void;
  clear(): void;
}

const KEY = 'smartrebalance:v1';

export class LocalStorageService implements StorageService {
  private memory: string | null = null; // fallback quando o navegador bloqueia localStorage

  load(): PortfolioState | null {
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(KEY);
    } catch {
      raw = this.memory;
    }
    if (!raw) return null;
    try {
      return parseBackup(raw);
    } catch {
      return null;
    }
  }

  save(state: PortfolioState): void {
    const raw = JSON.stringify(state);
    this.memory = raw;
    try {
      window.localStorage.setItem(KEY, raw);
    } catch {
      /* armazenamento indisponível: mantém em memória */
    }
  }

  clear(): void {
    this.memory = null;
    try {
      window.localStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
  }
}

export const storage: StorageService = new LocalStorageService();

// ---------- Backup JSON ----------

export interface BackupFile {
  app: 'SmartRebalance';
  exported_at: string;
  state: PortfolioState;
}

export function toBackupJson(state: PortfolioState): string {
  const file: BackupFile = { app: 'SmartRebalance', exported_at: new Date().toISOString(), state };
  return JSON.stringify(file, null, 2);
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';

/** Valida e normaliza um backup (aceita o arquivo exportado ou o estado puro). Lança Error com mensagem em PT-BR. */
export function parseBackup(raw: string): PortfolioState {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error('O conteúdo não é um JSON válido.');
  }
  const obj = data as Record<string, unknown>;
  const st = (obj && typeof obj === 'object' && 'state' in obj ? obj.state : obj) as Record<string, unknown>;
  if (!st || typeof st !== 'object') throw new Error('Estrutura de backup não reconhecida.');
  if (!Array.isArray(st.assets)) throw new Error('Backup sem a lista de ativos.');
  const cash = st.cash as Record<string, unknown> | undefined;
  if (!cash || !isNum(cash.amount)) throw new Error('Backup sem saldo de caixa válido.');

  const assets = (st.assets as Record<string, unknown>[]).map((a, i) => {
    if (!isStr(a.symbol) || !isNum(a.quantity) || !isNum(a.price) || !isNum(a.target_weight)) {
      throw new Error(`Ativo #${i + 1} incompleto (symbol, quantity, price e target_weight são obrigatórios).`);
    }
    return {
      id: isStr(a.id) ? a.id : `asset_${a.symbol.toLowerCase()}_${i}`,
      symbol: a.symbol.toUpperCase(),
      name: isStr(a.name) ? a.name : a.symbol,
      asset_class: (['CRYPTO', 'STOCK_BR', 'STOCK_US', 'CASH'].includes(a.asset_class as string)
        ? a.asset_class
        : 'CRYPTO') as PortfolioState['assets'][number]['asset_class'],
      provider_id: isStr(a.provider_id) ? a.provider_id : a.symbol.toLowerCase(),
      quantity: a.quantity,
      avg_price: isNum(a.avg_price) ? a.avg_price : a.price,
      price: a.price,
      price_updated_at: isStr(a.price_updated_at) ? a.price_updated_at : null,
      price_source: (isStr(a.price_source) ? a.price_source : 'MANUAL') as PortfolioState['assets'][number]['price_source'],
      target_weight: a.target_weight,
    };
  });

  const transactions = Array.isArray(st.transactions) ? (st.transactions as PortfolioState['transactions']) : [];
  const s = (st.settings ?? {}) as Partial<PortfolioState['settings']>;

  return reconcile({
    version: 1,
    assets,
    cash: { symbol: isStr(cash.symbol) ? cash.symbol : 'USDC', amount: cash.amount },
    pools: Array.isArray(st.pools) ? (st.pools as PortfolioState['pools']).filter((p) => p && isStr(p.id) && p.tokenA && p.tokenB && isNum(p.range_lower) && isNum(p.range_upper)) : [],
    tokenPrices: st.tokenPrices && typeof st.tokenPrices === 'object' ? (st.tokenPrices as PortfolioState['tokenPrices']) : {},
    transactions: transactions.filter(
      (t) =>
        t &&
        isStr(t.id) &&
        isStr(t.date) &&
        ['BUY', 'SELL', 'DEPOSIT', 'WITHDRAWAL', 'ADJUST_CASH', 'ADJUST_POSITION', 'POOL_DEPOSIT', 'POOL_WITHDRAW', 'POOL_FEES', 'POOL_SYNC'].includes(t.type) &&
        isNum(t.total_usd),
    ),
    settings: {
      strategy: s.strategy === 'TARGETS' ? 'TARGETS' : 'CASH_FLOOR',
      cashTarget: isNum(s.cashTarget) ? s.cashTarget : DEFAULT_SETTINGS.cashTarget,
      tolerance: isNum(s.tolerance) ? s.tolerance : DEFAULT_SETTINGS.tolerance,
      // Migração: dados de antes da estratégia 'caixa mínimo' usavam $ 10 como padrão, alto demais para carteiras pequenas.
      minTradeUsd: isNum(s.minTradeUsd) && !(s.strategy === undefined && s.minTradeUsd === 10) ? s.minTradeUsd : DEFAULT_SETTINGS.minTradeUsd,
      autoRefreshPrices: typeof s.autoRefreshPrices === 'boolean' ? s.autoRefreshPrices : DEFAULT_SETTINGS.autoRefreshPrices,
      priceCacheTtlSec: isNum(s.priceCacheTtlSec) ? s.priceCacheTtlSec : DEFAULT_SETTINGS.priceCacheTtlSec,
      takeProfitEnabled: typeof s.takeProfitEnabled === 'boolean' ? s.takeProfitEnabled : DEFAULT_SETTINGS.takeProfitEnabled,
      takeProfitPct: isNum(s.takeProfitPct) ? s.takeProfitPct : DEFAULT_SETTINGS.takeProfitPct,
      buyDipPct: isNum(s.buyDipPct) ? s.buyDipPct : DEFAULT_SETTINGS.buyDipPct,
      maxCashPerBuyPct: isNum(s.maxCashPerBuyPct) ? s.maxCashPerBuyPct : DEFAULT_SETTINGS.maxCashPerBuyPct,
    },
    priceStatus: { state: 'idle', message: null, last_success_at: null },
    simulation: (st.simulation as PortfolioState['simulation']) ?? null,
  });
}
