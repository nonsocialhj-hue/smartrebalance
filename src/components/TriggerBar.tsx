import type { PositionAnalysis, Settings } from '../types';
import { price as fmtPrice } from '../utils/format';

/**
 * Régua de preço: zona de compra à esquerda, zona de venda do lucro à direita,
 * e um ponto marcando a cotação atual entre as duas.
 */
export function TriggerBar({ p, settings }: { p: PositionAnalysis; settings: Settings }) {
  const buyAt = p.dipRef * (1 - settings.buyDipPct / 100);
  const sellAt = p.profitRef * (1 + settings.takeProfitPct / 100);
  const now = p.asset.price;
  if (!(buyAt > 0 && sellAt > 0 && now > 0)) return <span className="text-[13px] text-muted">Sem preço médio ainda.</span>;
  const lo = Math.min(buyAt, now) * 0.97;
  const hi = Math.max(sellAt, now) * 1.03;
  const x = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`;
  const inSell = now >= sellAt;
  const inBuy = now <= buyAt;
  return (
    <div>
      <div
        className="relative h-3 rounded-full bg-ink/[0.07]"
        role="img"
        aria-label={`Cotação ${fmtPrice(now)}. Comprar mais a partir de ${fmtPrice(buyAt)}; vender lucro a partir de ${fmtPrice(sellAt)}.`}
      >
        <div className="absolute inset-y-0 left-0 rounded-l-full bg-sky/50" style={{ width: x(buyAt) }} />
        <div className="absolute inset-y-0 right-0 rounded-r-full bg-gain/35" style={{ left: x(sellAt) }} />
        <div
          className={`absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface shadow ${inSell ? 'bg-gain' : inBuy ? 'bg-sky' : 'bg-ink'}`}
          style={{ left: x(now) }}
        />
      </div>
      <dl className="tnum mt-1.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 text-[12px] leading-snug">
        <dt className="text-muted">Compra até</dt>
        <dd className="num text-right font-semibold text-ink">{fmtPrice(buyAt)}</dd>
        <dt className="text-muted">Vende a partir de</dt>
        <dd className="num text-right font-semibold text-ink">{fmtPrice(sellAt)}</dd>
      </dl>
    </div>
  );
}
