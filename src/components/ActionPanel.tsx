import { AlertTriangle, ArrowDownRight, ArrowUpRight, CheckCircle2, PiggyBank, Wallet } from 'lucide-react';
import type { PortfolioSummary, Settings, Suggestion } from '../types';
import { pct, qty, usd } from '../utils/format';
import { Button } from './ui';

/** "O que fazer agora": cada sugestão do motor vira uma linha com uma ação. */
export function ActionPanel({
  summary,
  settings,
  onDo,
  onApplyAll,
  onPool,
}: {
  onPool: (poolId: string) => void;
  summary: PortfolioSummary;
  settings: Settings;
  onDo: (s: Suggestion) => void;
  onApplyAll: () => void;
}) {
  const order: Record<Suggestion['reason'], number> = { PROFIT: 0, CASH: 1, REBALANCE: 2, DIP: 3 };
  const actions = summary.suggestions
    .filter((s) => s.action !== 'HOLD')
    .sort((a, b) => (a.action === b.action ? order[a.reason] - order[b.reason] : a.action === 'SELL' ? -1 : 1) || b.amountUsd - a.amountUsd);
  const doable = actions.filter((s) => s.amountUsd > 0);
  const empty = summary.totalEquity <= 0;
  const floor = settings.strategy === 'CASH_FLOOR';
  const poolAlerts = summary.pools.filter((p) => p.pool.status === 'OPEN' && (p.status === 'ABOVE' || p.status === 'BELOW' || p.nearEdge));
  const projectedCash = summary.cash.amount + doable.reduce((t, s) => t + (s.action === 'SELL' ? s.amountUsd : -s.amountUsd), 0);
  const projectedPct = summary.totalEquity > 0 ? (projectedCash / summary.totalEquity) * 100 : 0;

  const rule = floor
    ? `Regra: manter no mínimo ${Math.round(settings.cashTarget)}% em caixa, vender o lucro quando uma moeda sobe ${Math.round(settings.takeProfitPct)}% e comprar quando cai ${Math.round(settings.buyDipPct)}%.`
    : `Meta: ${Math.round(100 - settings.cashTarget)}% em ativos e ${Math.round(settings.cashTarget)}% em caixa. Só avisamos quando algo sai mais de ${pct(settings.tolerance, { digits: 0 })} da meta.`;

  return (
    <section className="rounded-2xl bg-surface p-5 shadow-sm sm:p-6" aria-labelledby="todo-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="todo-title" className="font-display text-[26px] font-semibold leading-tight">
            O que fazer agora
          </h2>
          <p className="mt-1 text-[15px] text-muted">{rule}</p>
        </div>
        {doable.length > 1 && (
          <Button size="sm" onClick={onApplyAll} title="Registra todas as operações pelo preço do app">
            Já fiz todas ao preço do app
          </Button>
        )}
      </div>

      {empty ? (
        <div className="mt-5 rounded-xl border border-dashed border-line p-6 text-[15px] text-muted">
          Sua carteira está vazia. Use <b className="text-ink">Registrar</b> para lançar seu caixa e suas compras.
        </div>
      ) : actions.length === 0 && poolAlerts.length === 0 ? (
        <div className="mt-5 flex items-center gap-3 rounded-xl bg-gain/10 p-5">
          <CheckCircle2 className="shrink-0 text-gain" size={28} />
          <div>
            <div className="font-display text-xl font-semibold">{floor ? 'Nada a fazer agora. Aguarde.' : 'Nada a fazer. A carteira está na meta.'}</div>
            <div className="text-[15px] text-muted">
              {floor ? 'Os preços de venda e de compra de cada moeda estão na tabela Carteira.' : 'O app recalcula sozinho quando os preços mudam.'}
            </div>
          </div>
        </div>
      ) : (
        <ul className="mt-5 grid gap-3">
          {actions.map((s) => (
            <ActionRow key={s.assetId} s={s} cashTarget={settings.cashTarget} onDo={() => onDo(s)} />
          ))}
        </ul>
      )}

      {!empty && poolAlerts.length > 0 && (
        <ul className="mt-3 grid gap-2">
          {poolAlerts.map((p) => {
            const out = p.status === 'ABOVE' || p.status === 'BELOW';
            return (
              <li key={p.pool.id} className={`flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 ${out ? 'border-accent/50 bg-accent/[0.07]' : 'border-line bg-ink/[0.03]'}`}>
                <AlertTriangle size={20} className="shrink-0 text-accent" />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">
                    Pool {p.name} {out ? `fora do range (${p.status === 'ABOVE' ? 'acima' : 'abaixo'})` : `perto da borda do range`}
                  </div>
                  <div className="text-[14px] text-muted [font-variant-numeric:tabular-nums]">
                    {out
                      ? `Está 100% em ${p.status === 'ABOVE' ? p.pool.tokenB.symbol : p.pool.tokenA.symbol} e não gera taxas. Considere retirar e reabrir com um range que inclua o preço atual.`
                      : `O preço está a ${p.edgeDistancePct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% da borda. Se sair, a pool para de gerar taxas.`}
                  </div>
                </div>
                <Button size="sm" onClick={() => onPool(p.pool.id)}>
                  Ver pool
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      {!empty && summary.cash.outOfBand && !actions.some((a) => a.reason === 'CASH' || a.reason === 'REBALANCE') && (
        <p className="mt-4 flex items-start gap-2 rounded-lg bg-ink/[0.04] px-3 py-2.5 text-[14px] text-muted">
          <Wallet size={16} className="mt-0.5 shrink-0" />
          <span>
            {projectedPct >= settings.cashTarget - 0.05
              ? `Caixa em ${pct(summary.cash.currentWeight)}, abaixo do mínimo de ${Math.round(settings.cashTarget)}%. Com ${doable.length > 1 ? 'as operações sugeridas' : 'a operação sugerida'}, ele vai para ${pct(projectedPct)}.`
              : floor
                ? `${summary.cash.message.replace(': o app sugere vender parte do lucro para repor.', '.')} Nenhuma moeda tem lucro para cobrir isso agora; o caixa será reposto quando houver lucro, ou com um aporte.`
                : summary.cash.message}
          </span>
        </p>
      )}
    </section>
  );
}

const STYLE = {
  PROFIT: { box: 'border-gain/40 bg-gain/[0.07]', icon: 'bg-gain text-white', btn: 'primary' as const },
  CASH: { box: 'border-accent/40 bg-accent/[0.06]', icon: 'bg-accent text-[#10223a]', btn: 'accent' as const },
  REBALANCE_SELL: { box: 'border-accent/40 bg-accent/[0.06]', icon: 'bg-accent text-[#10223a]', btn: 'accent' as const },
  BUY: { box: 'border-sky/50 bg-sky/[0.08]', icon: 'bg-sky text-[#10223a]', btn: 'primary' as const },
};

function ActionRow({ s, cashTarget, onDo }: { s: Suggestion; cashTarget: number; onDo: () => void }) {
  const sell = s.action === 'SELL';
  const blocked = s.amountUsd <= 0;
  const st = s.reason === 'PROFIT' ? STYLE.PROFIT : s.reason === 'CASH' && sell ? STYLE.CASH : sell ? STYLE.REBALANCE_SELL : STYLE.BUY;
  const amount = <span className="num">{usd(s.amountUsd)}</span>;

  let title: React.ReactNode;
  if (blocked) title = <>Comprar {s.symbol} quando tiver caixa</>;
  else if (s.reason === 'PROFIT') title = <>Realizar lucro: vender {amount} de {s.symbol}</>;
  else if (s.reason === 'CASH' && sell) title = <>Repor o caixa: vender {amount} de {s.symbol}</>;
  else if (s.reason === 'DIP') title = <>Comprar na queda: {amount} de {s.symbol}</>;
  else title = <>{sell ? 'Vender' : 'Comprar'} {amount} de {s.symbol}</>;

  const a = s.analysis;
  const why =
    s.reason === 'REBALANCE'
      ? sell
        ? `${s.symbol} está com ${pct(a.currentWeight)} da carteira; a meta é ${pct(a.targetWeight)}. Vender reforça o caixa de ${Math.round(cashTarget)}%.`
        : `${s.symbol} está com ${pct(a.currentWeight)} da carteira; a meta é ${pct(a.targetWeight)}.`
      : s.message;

  return (
    <li className={`grid gap-3 rounded-xl border p-4 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center ${st.box}`}>
      <span className={`hidden h-12 w-12 place-items-center rounded-xl sm:grid ${st.icon}`}>
        {s.reason === 'PROFIT' ? <PiggyBank size={24} /> : sell ? <ArrowUpRight size={24} /> : <ArrowDownRight size={24} />}
      </span>
      <div>
        <div className="font-display text-xl font-semibold leading-tight">{title}</div>
        <div className="mt-0.5 text-[14px] text-muted [font-variant-numeric:tabular-nums]">
          {!blocked && (
            <>
              ≈ {qty(s.quantity)} {s.symbol} a {usd(s.price)} ·{' '}
            </>
          )}
          {why}
        </div>
      </div>
      {!blocked && (
        <Button variant={st.btn} onClick={onDo} className="w-full sm:w-auto">
          Já fiz, registrar
        </Button>
      )}
    </li>
  );
}
