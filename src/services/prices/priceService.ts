import type { Asset } from '../../types';
import { groupByAdapter } from './registry';
import { RateLimitError, type PriceQuote } from './types';

export interface RefreshResult {
  quotes: PriceQuote[];
  fromCache: boolean;
  errors: string[];
  rateLimited: boolean;
  fetched_at: string | null;
}

interface CacheEntry {
  key: string;
  quotes: PriceQuote[];
  fetched_at: string;
}

const CACHE_KEY = 'smartrebalance:price-cache';

function readCache(): CacheEntry | null {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as CacheEntry) : null;
  } catch {
    return memoryCache;
  }
}
let memoryCache: CacheEntry | null = null;
function writeCache(entry: CacheEntry) {
  memoryCache = entry;
  try {
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(entry));
  } catch {
    /* ignore */
  }
}

/**
 * Serviço de preços com cache + fallback.
 * - Respeita um TTL: dentro dele devolve o cache sem ir à rede (evita rate limit).
 * - Se um provedor falhar, devolve o erro e o app mantém os últimos preços salvos.
 */
export async function refreshPrices(
  assets: Asset[],
  opts: { ttlSec: number; force?: boolean; signal?: AbortSignal },
): Promise<RefreshResult> {
  const key = assets
    .map((a) => `${a.asset_class}:${a.provider_id}`)
    .sort()
    .join('|');

  const cached = readCache();
  if (!opts.force && cached && cached.key === key) {
    const age = (Date.now() - new Date(cached.fetched_at).getTime()) / 1000;
    if (age < opts.ttlSec) {
      return { quotes: cached.quotes, fromCache: true, errors: [], rateLimited: false, fetched_at: cached.fetched_at };
    }
  }

  const groups = groupByAdapter(assets);
  const quotes: PriceQuote[] = [];
  const errors: string[] = [];
  let rateLimited = false;

  await Promise.all(
    [...groups.entries()].map(async ([adapter, list]) => {
      try {
        quotes.push(...(await adapter.fetchPrices(list, opts.signal)));
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        if (err instanceof RateLimitError) rateLimited = true;
        errors.push((err as Error).message);
      }
    }),
  );

  const fetched_at = new Date().toISOString();
  if (quotes.length > 0 && errors.length === 0) writeCache({ key, quotes, fetched_at });
  return { quotes, fromCache: false, errors, rateLimited, fetched_at: quotes.length ? fetched_at : null };
}

export function clearPriceCache() {
  memoryCache = null;
  try {
    window.localStorage.removeItem(CACHE_KEY);
  } catch {
    /* ignore */
  }
}
