import type { AssetClass } from '../../types';
import type { PriceProviderAdapter, PriceQuote } from './types';

/**
 * Provedor "manual": não busca nada na rede. Usado para classes ainda sem
 * integração (ações BR/US). Os preços desses ativos são mantidos pela edição
 * manual na tela de Configurações, e o rebalanceamento funciona normalmente.
 */
export class ManualPriceAdapter implements PriceProviderAdapter {
  readonly id = 'manual';
  readonly label = 'Manual';
  constructor(readonly assetClasses: AssetClass[]) {}

  async fetchPrices(): Promise<PriceQuote[]> {
    return [];
  }
}
