import type { Asset, AssetClass } from '../../types';

export interface PriceQuote {
  assetId: string;
  price: number;
  fetched_at: string; // ISO
}

export class RateLimitError extends Error {
  constructor(message = 'Limite de requisições da API atingido.') {
    super(message);
    this.name = 'RateLimitError';
  }
}

/**
 * Adaptador de provedor de preço. Para suportar uma nova classe de ativo
 * (ex.: ações da B3 ou dos EUA), crie um adaptador que implemente esta interface
 * e registre-o em `registry.ts`. O motor de rebalanceamento não muda.
 */
export interface PriceProviderAdapter {
  readonly id: string;
  readonly label: string;
  readonly assetClasses: AssetClass[];
  /** Retorna cotações em USD para os ativos que conseguir; ignora os que não encontrar. */
  fetchPrices(assets: Asset[], signal?: AbortSignal): Promise<PriceQuote[]>;
}
