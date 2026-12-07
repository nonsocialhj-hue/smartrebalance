import type { PortfolioSummary, Settings } from '../types';
import { pct, usd } from '../utils/format';

/** Resumo: patrimônio, lucro, caixa (com correção rápida) e a régua ativos × caixa. */
export function SummaryCard({ summary, settings, onFixCash }: { summary: PortfolioSummary; settings: Settings; onFixCash: () => void }) {
  const aT = 100 - settings.cashTarget;
  const aW = Math.max(0, Math.min(100, summary.assetsWeight));
  const gain = summary.totalPnl >= 0;
  const available = summary.positions.reduce((t, p) => t + Math.max(0, p.pnl), 0);
  const floor = settings.strategy === 'CASH_FLOOR';
  const cashFree = Math.max(0, summary.cash.diffUsd);
  return (
    <section className="grid gap-5 rounded-2xl bg-surface p-5 shadow-sm sm:p-6" aria-label="Resumo da carteira">
      <div>
        <div className="text-[14px] font-medium text-muted">Patrimônio total</div>
        <div className="num font-display text-[clamp(30px,3.2vw,44px)] font-semibold leading-none">{usd(summary.totalEquity)}</div>
        <div className="tnum mt-2 text-[16px]">
          <span className={`num font-semibold ${gain ? 'text-gain' : 'text-loss'}`}>
            {usd(summary.totalPnl, { signed: true })} ({pct(summary.totalReturnPct, { signed: true })})
          </span>{' '}
          <span className="text-muted">
            sobre <span className="num">{usd(summary.netContributions)}</span> investidos
          </span>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 border-t border-line pt-3 text-[13px]">
          <div className="min-w-0">
            <dt className="text-muted">Lucro em aberto</dt>
            <dd className="num font-semibold text-ink">{usd(available)}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-muted">Lucro já realizado</dt>
            <dd className={`num font-semibold ${summary.realizedPnl > 0 ? 'text-gain' : summary.realizedPnl < 0 ? 'text-loss' : 'text-ink'}`}>
              {usd(summary.realizedPnl, { signed: summary.realizedPnl !== 0 })}
            </dd>
          </div>
        </dl>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-ink/[0.04] p-3">
          <div className="text-[13px] text-muted">Em ativos</div>
          <div className="num font-display text-xl font-semibold">{usd(summary.assetsValue)}</div>
          <div className="tnum text-[13px] text-muted">
            {pct(summary.assetsWeight)}
            {floor ? ' da carteira' : ` · meta ${Math.round(aT)}%`}
          </div>
          {summary.poolsValue > 0 && (
            <div className="tnum mt-1 text-[12px] font-medium text-ink">
              inclui <span className="num">{usd(summary.poolsValue)}</span> em pools
            </div>
          )}
        </div>
        <div className={`rounded-xl p-3 ${summary.cash.outOfBand ? 'bg-accent/15' : 'bg-ink/[0.04]'}`}>
          <div className="flex items-center justify-between text-[13px] text-muted">
            <span>Caixa</span>
            <button type="button" onClick={onFixCash} className="-my-1 rounded px-1.5 py-1 font-semibold text-ink underline decoration-sky decoration-2 underline-offset-4 hover:bg-ink/5">
              Corrigir
            </button>
          </div>
          <div className="num font-display text-xl font-semibold">{usd(summary.cash.amount)}</div>
          <div className="tnum text-[13px] text-muted">
            {pct(summary.cash.currentWeight)} · {floor ? 'mínimo' : 'meta'} {Math.round(settings.cashTarget)}%
          </div>
          {floor && (
            <div className="tnum mt-1 text-[12px] font-medium leading-snug">
              {summary.cash.outOfBand ? <span className="text-accent">faltam {usd(-summary.cash.diffUsd)}</span> : <span className="text-ink">{usd(cashFree)} livres para quedas</span>}
            </div>
          )}
        </div>
      </div>

      <div>
        <div className="relative h-7 overflow-hidden rounded-lg bg-sky/30" role="img" aria-label={`Ativos ${pct(aW)}, caixa ${pct(100 - aW)}. ${floor ? 'Caixa mínimo' : 'Meta de caixa'} ${Math.round(settings.cashTarget)}%.`}>
          <div className="absolute inset-y-0 left-0 bg-ink/85 transition-[width] duration-500" style={{ width: `${aW}%` }} />
          <div className="absolute inset-y-[-2px] w-[3px] bg-accent" style={{ left: `calc(${aT}% - 1.5px)` }} />
        </div>
        <div className="mt-1.5 flex justify-between gap-2 text-[12px] text-muted">
          <span>Ativos</span>
          <span>Caixa</span>
        </div>
        <p className="mt-1 text-center text-[12px] text-muted">
          <span className="mr-1 inline-block h-2.5 w-[3px] translate-y-[1px] bg-accent" aria-hidden />
          {floor ? `caixa mínimo de ${Math.round(settings.cashTarget)}%` : `meta ${Math.round(aT)}/${Math.round(settings.cashTarget)}`}
        </p>
      </div>
    </section>
  );
}
