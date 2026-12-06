import type { Asset, AssetClass } from '../../types';
import { CoinGeckoAdapter } from './coingecko';
import { ManualPriceAdapter } from './manual';
import type { PriceProviderAdapter } from './types';

/**
 * Registro de provedores por classe de ativo.
 * Para ligar ações no futuro: implemente, por ex., `BrapiAdapter` (STOCK_BR) ou
 * `AlphaVantageAdapter` (STOCK_US) e substitua a entrada correspondente aqui.
 */
const adapters: PriceProviderAdapter[] = [
  new CoinGeckoAdapter(),
  new ManualPriceAdapter(['STOCK_BR', 'STOCK_US']),
];

export function adapterFor(cls: AssetClass): PriceProviderAdapter | null {
  return adapters.find((a) => a.assetClasses.includes(cls)) ?? null;
}

/** Agrupa ativos pelo adaptador responsável. CASH não tem cotação (vale $ 1). */
export function groupByAdapter(assets: Asset[]): Map<PriceProviderAdapter, Asset[]> {
  const map = new Map<PriceProviderAdapter, Asset[]>();
  for (const asset of assets) {
    if (asset.asset_class === 'CASH') continue;
    const ad = adapterFor(asset.asset_class);
    if (!ad) continue;
    map.set(ad, [...(map.get(ad) ?? []), asset]);
  }
  return map;
}
