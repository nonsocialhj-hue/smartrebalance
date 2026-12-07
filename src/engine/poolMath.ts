/**
 * Matemática de liquidez concentrada (Uniswap v3 / Orca Whirlpools / Raydium CLMM).
 * Preço P = quanto vale 1 token A em token B. Range [Pa, Pb].
 * Na Meteora (DLMM, por bins) o resultado é uma boa estimativa para distribuição "spot";
 * use "Conferir com a DEX" para calibrar com as quantidades reais.
 */

const EPS = 1e-18;

function bounds(pa: number, pb: number) {
  const lo = Math.min(pa, pb);
  const hi = Math.max(pa, pb);
  return { sa: Math.sqrt(lo), sb: Math.sqrt(hi), lo, hi };
}

/** Liquidez L a partir das quantidades depositadas ao preço P. */
export function liquidityFromAmounts(amountA: number, amountB: number, price: number, pa: number, pb: number): number {
  const { sa, sb, lo, hi } = bounds(pa, pb);
  if (!(sb > sa) || !(price > 0)) return 0;
  const sp = Math.sqrt(price);
  if (price <= lo) return amountA > 0 ? (amountA * sa * sb) / (sb - sa) : 0;
  if (price >= hi) return amountB > 0 ? amountB / (sb - sa) : 0;
  const lA = amountA > 0 ? (amountA * sp * sb) / (sb - sp) : 0;
  const lB = amountB > 0 ? amountB / (sp - sa) : 0;
  if (lA > EPS && lB > EPS) return (lA + lB) / 2; // depósito real raramente bate na casa decimal
  return Math.max(lA, lB);
}

/** Quantidades de A e B que uma liquidez L representa ao preço P. */
export function amountsFromLiquidity(liquidity: number, price: number, pa: number, pb: number): { a: number; b: number } {
  const { sa, sb, lo, hi } = bounds(pa, pb);
  if (!(liquidity > 0) || !(sb > sa) || !(price > 0)) return { a: 0, b: 0 };
  if (price <= lo) return { a: (liquidity * (sb - sa)) / (sa * sb), b: 0 };
  if (price >= hi) return { a: 0, b: liquidity * (sb - sa) };
  const sp = Math.sqrt(price);
  return { a: (liquidity * (sb - sp)) / (sp * sb), b: liquidity * (sp - sa) };
}

/** Proporção sugerida de B por 1 unidade de A para depositar ao preço P (ajuda o formulário). */
export function ratioBPerA(price: number, pa: number, pb: number): number | null {
  const { lo, hi } = bounds(pa, pb);
  if (!(price > lo && price < hi)) return null;
  const one = amountsFromLiquidity(1, price, pa, pb);
  return one.a > 0 ? one.b / one.a : null;
}

/**
 * Liquidez ancorada no valor: o L cujo valor, aos preços do momento, é igual ao valor
 * informado. Garante que logo após o depósito o app mostre exatamente o que foi depositado,
 * mesmo que as quantidades digitadas não estejam na proporção perfeita do range.
 */
export function liquidityForValue(valueUsd: number, priceA: number, priceB: number, pa: number, pb: number): number {
  if (!(valueUsd > 0) || !(priceA > 0) || !(priceB > 0)) return 0;
  const one = amountsFromLiquidity(1, priceA / priceB, pa, pb);
  const perL = one.a * priceA + one.b * priceB;
  return perL > 0 ? valueUsd / perL : 0;
}
