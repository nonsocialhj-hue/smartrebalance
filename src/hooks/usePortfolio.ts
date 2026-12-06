import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PortfolioState } from '../types';
import { createSampleState } from '../data/seed';
import { storage } from '../services/storage';
import { refreshPrices } from '../services/prices/priceService';
import { setPrices } from '../engine/portfolio';
import { reconcile } from '../engine/ledger';
import { summarize } from '../engine/rebalance';

export type Result = { ok: true } | { ok: false; error: string };
export type Mutator = (s: PortfolioState) => PortfolioState;

/**
 * Estado central da carteira. Toda mutação passa por `run`, que aplica uma
 * função pura do motor, persiste via StorageService e devolve sucesso/erro.
 */
export function usePortfolio() {
  const [state, setState] = useState<PortfolioState>(() => reconcile(storage.load() ?? createSampleState()));
  const ref = useRef(state);
  ref.current = state;

  useEffect(() => {
    storage.save(state);
  }, [state]);

  const run = useCallback((fn: Mutator): Result => {
    try {
      const next = fn(ref.current);
      ref.current = next;
      setState(next);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }, []);

  const summary = useMemo(() => summarize(state), [state]);

  // ---------- Preços (API + cache + fallback) ----------
  const inflight = useRef<AbortController | null>(null);

  const syncPrices = useCallback(
    async (force = false): Promise<Result> => {
      const current = ref.current;
      if (current.simulation) return { ok: false, error: 'Simulação ativa: desfaça ou mantenha os preços simulados antes de atualizar.' };
      const fetchable = current.assets.filter((a) => a.asset_class !== 'CASH');
      if (fetchable.length === 0) return { ok: true };

      inflight.current?.abort();
      const ctrl = new AbortController();
      inflight.current = ctrl;
      run((s) => ({ ...s, priceStatus: { ...s.priceStatus, state: 'loading', message: null } }));

      const res = await refreshPrices(fetchable, { ttlSec: current.settings.priceCacheTtlSec, force, signal: ctrl.signal });
      if (ctrl.signal.aborted) return { ok: true };

      let message: string | null = null;
      if (res.errors.length) {
        message = `${res.errors.join(' ')} Mantidos os últimos preços salvos.`;
      } else {
        const missing = fetchable.filter((a) => a.asset_class === 'CRYPTO' && !res.quotes.some((q) => q.assetId === a.id));
        if (missing.length) message = `Sem cotação para ${missing.map((a) => a.symbol).join(', ')} (confira o ID CoinGecko).`;
        else if (res.fromCache) message = 'Preços do cache (dentro do intervalo mínimo entre consultas).';
      }

      run((s) => {
        if (s.simulation) return s; // usuário começou a simular enquanto buscava
        const withPrices = res.quotes.length
          ? setPrices(s, res.quotes.map((q) => ({ assetId: q.assetId, price: q.price, at: q.fetched_at })), 'API')
          : s;
        return {
          ...withPrices,
          priceStatus: {
            state: res.errors.length && !res.quotes.length ? 'error' : 'ok',
            message,
            last_success_at: res.fetched_at ?? s.priceStatus.last_success_at,
          },
        };
      });
      return res.errors.length && !res.quotes.length ? { ok: false, error: message ?? 'Falha ao atualizar preços.' } : { ok: true };
    },
    [run],
  );

  // Atualiza na abertura e periodicamente (pausa durante simulação).
  const assetKey = state.assets.map((a) => `${a.id}:${a.provider_id}:${a.asset_class}`).join('|');
  useEffect(() => {
    if (!state.settings.autoRefreshPrices || state.simulation) return;
    void syncPrices(false);
    const ms = Math.max(30, state.settings.priceCacheTtlSec * 2) * 1000;
    const t = window.setInterval(() => void syncPrices(false), ms);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assetKey, state.settings.autoRefreshPrices, state.settings.priceCacheTtlSec, state.simulation === null, syncPrices]);

  return { state, summary, run, syncPrices };
}
