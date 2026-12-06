import type { Asset } from '../../types';
import { RateLimitError, type PriceProviderAdapter, type PriceQuote } from './types';

const ENDPOINT = 'https://api.coingecko.com/api/v3/simple/price';

/** API pública da CoinGecko (sem chave). Uma única chamada para todos os ativos cripto. */
export class CoinGeckoAdapter implements PriceProviderAdapter {
  readonly id = 'coingecko';
  readonly label = 'CoinGecko';
  readonly assetClasses = ['CRYPTO' as const];

  async fetchPrices(assets: Asset[], signal?: AbortSignal): Promise<PriceQuote[]> {
    const ids = [...new Set(assets.map((a) => a.provider_id.trim().toLowerCase()).filter(Boolean))];
    if (ids.length === 0) return [];

    const url = `${ENDPOINT}?ids=${encodeURIComponent(ids.join(','))}&vs_currencies=usd`;
    let res: Response;
    try {
      res = await fetch(url, { signal, headers: { accept: 'application/json' } });
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      throw new Error('Sem conexão com a CoinGecko (rede ou navegador bloqueou a requisição).');
    }
    if (res.status === 429) throw new RateLimitError('CoinGecko: limite de requisições atingido. Tente em 1 minuto.');
    if (!res.ok) throw new Error(`CoinGecko respondeu ${res.status}.`);

    const json = (await res.json()) as Record<string, { usd?: number }>;
    const now = new Date().toISOString();
    const quotes: PriceQuote[] = [];
    for (const a of assets) {
      const p = json[a.provider_id.trim().toLowerCase()]?.usd;
      if (typeof p === 'number' && p > 0) quotes.push({ assetId: a.id, price: p, fetched_at: now });
    }
    return quotes;
  }
}
