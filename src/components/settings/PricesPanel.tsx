import { useEffect, useMemo, useState } from 'react';
import { FlaskConical, RefreshCw, RotateCcw, Check } from 'lucide-react';
import type { PortfolioState, Settings } from '../../types';
import { simulateChange } from '../../engine/portfolio';
import { summarize } from '../../engine/rebalance';
import { dateTime, parseNumber, pct, price as fmtPrice, relativeTime, usd } from '../../utils/format';
import { Button, Card, Field, SectionTitle, inputCls } from '../ui';

const SOURCE = { API: 'CoinGecko', MANUAL: 'manual', SIMULATION: 'simulado', SEED: 'exemplo', TRADE: 'da compra' } as const;

/** Status da API, atualização automática e edição manual de preços (fallback). */
export function PricesPanel({
  state,
  onRefresh,
  onManualPrice,
  onSettings,
}: {
  state: PortfolioState;
  onRefresh: () => void;
  onManualPrice: (assetId: string, price: number) => void;
  onSettings: (s: Partial<Settings>) => void;
}) {
  const [edits, setEdits] = useState<Record<string, string>>({});
  const ps = state.priceStatus;
  const commit = (id: string) => {
    const v = parseNumber(edits[id] ?? '');
    if (v > 0) onManualPrice(id, v);
    setEdits((e) => {
      const { [id]: _drop, ...rest } = e;
      return rest;
    });
  };

  return (
    <Card className="p-4 sm:p-6">
      <SectionTitle
        title="Cotações"
        sub={
          <>
            Fonte: API pública da CoinGecko, com cache de {state.settings.priceCacheTtlSec}s. Última consulta bem-sucedida:{' '}
            <span title={dateTime(ps.last_success_at)}>{relativeTime(ps.last_success_at)}</span>.
          </>
        }
        right={
          <Button onClick={onRefresh} disabled={ps.state === 'loading' || !!state.simulation}>
            <RefreshCw size={16} className={ps.state === 'loading' ? 'animate-spin' : ''} /> Buscar agora
          </Button>
        }
      />
      {ps.message && (
        <p className={`mb-4 rounded-lg px-3 py-2 text-sm ${ps.state === 'error' ? 'bg-accent/15 text-ink' : 'bg-sky/15 text-ink'}`}>{ps.message}</p>
      )}

      <label className="mb-4 flex min-h-11 cursor-pointer items-center gap-3">
        <input
          type="checkbox"
          checked={state.settings.autoRefreshPrices}
          onChange={(e) => onSettings({ autoRefreshPrices: e.target.checked })}
          className="h-5 w-5 accent-[rgb(var(--accent))]"
        />
        <span className="text-[15px]">
          Atualizar automaticamente a cada {state.settings.priceCacheTtlSec * 2}s <span className="text-muted">(pausa durante simulações)</span>
        </span>
      </label>

      <ul className="divide-y divide-line">
        {state.assets.map((a) => (
          <li key={a.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 sm:grid-cols-[180px_minmax(0,1fr)_200px]">
            <div>
              <div className="font-display font-semibold">{a.symbol}</div>
              <div className="text-[12px] text-muted">
                {SOURCE[a.price_source]} · {relativeTime(a.price_updated_at)}
              </div>
            </div>
            <div className="num hidden text-right font-medium sm:block">{fmtPrice(a.price)}</div>
            <input
              className={`${inputCls} col-span-2 sm:col-span-1`}
              inputMode="decimal"
              aria-label={`Preço manual de ${a.symbol}`}
              placeholder={`Editar (${fmtPrice(a.price)})`}
              value={edits[a.id] ?? ''}
              onChange={(e) => setEdits((x) => ({ ...x, [a.id]: e.target.value }))}
              onBlur={() => edits[a.id] && commit(a.id)}
              onKeyDown={(e) => e.key === 'Enter' && commit(a.id)}
            />
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[13px] text-muted">
        Se a API falhar ou atingir o limite de consultas, o app mantém os últimos preços salvos. Digite um valor e pressione Enter para fixar um preço manual.
      </p>
    </Card>
  );
}

/** Simulador rápido de variação: aplica +x% / −x% e mostra o efeito no rebalanceamento antes e depois. */
export function SimulatorPanel({
  state,
  onSimulate,
  onUndo,
  onKeep,
}: {
  state: PortfolioState;
  onSimulate: (ids: string[], pct: number) => void;
  onUndo: () => void;
  onKeep: () => void;
}) {
  const ALL = '__all__';
  const [target, setTarget] = useState<string>(state.assets.find((a) => a.symbol === 'SOL')?.id ?? state.assets[0]?.id ?? ALL);
  const [change, setChange] = useState(20);
  useEffect(() => {
    if (target !== ALL && !state.assets.some((a) => a.id === target)) setTarget(state.assets[0]?.id ?? ALL);
  }, [state.assets, target]);

  const ids = target === ALL ? state.assets.map((a) => a.id) : [target];
  const preview = useMemo(() => {
    if (ids.length === 0) return null;
    return summarize(simulateChange(state, ids, change));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, target, change]);
  const actions = preview?.suggestions.filter((s) => s.action !== 'HOLD' && s.amountUsd > 0) ?? [];

  return (
    <Card className="p-4 sm:p-6">
      <SectionTitle title="Simulador rápido de variação" sub="Teste uma alta ou queda e veja o motor reagir. Desfaça quando quiser." />

      {state.simulation && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-accent/50 bg-accent/[0.08] p-3">
          <FlaskConical size={18} className="text-accent" />
          <span className="flex-1 text-[15px]">
            Simulação ativa desde {dateTime(state.simulation.started_at)}. Os preços simulados alimentam o painel; a atualização automática está pausada.
          </span>
          <Button size="sm" onClick={onKeep}>
            <Check size={15} /> Manter preços
          </Button>
          <Button size="sm" variant="primary" onClick={onUndo}>
            <RotateCcw size={15} /> Desfazer simulação
          </Button>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-[220px_minmax(0,1fr)]">
        <Field label="Ativo">
          <select className={inputCls} value={target} onChange={(e) => setTarget(e.target.value)}>
            {state.assets.map((a) => (
              <option key={a.id} value={a.id}>
                {a.symbol}
              </option>
            ))}
            <option value={ALL}>Todos os ativos</option>
          </select>
        </Field>
        <div>
          <div className="mb-1 flex items-baseline justify-between">
            <span className="text-sm font-medium">Variação de preço</span>
            <span className={`num font-display text-2xl font-semibold ${change >= 0 ? 'text-gain' : 'text-loss'}`}>{pct(change, { signed: true, digits: 0 })}</span>
          </div>
          <input
            type="range"
            min={-60}
            max={100}
            step={1}
            value={change}
            onChange={(e) => setChange(Number(e.target.value))}
            className="h-11 w-full accent-[rgb(var(--accent))]"
            aria-label="Variação percentual"
          />
          <div className="flex flex-wrap gap-2">
            {[-50, -25, -10, 10, 20, 50].map((v) => (
              <Button key={v} size="sm" variant={change === v ? 'primary' : 'outline'} onClick={() => setChange(v)}>
                {v > 0 ? '+' : '−'}
                {Math.abs(v)}%
              </Button>
            ))}
          </div>
        </div>
      </div>

      {preview && (
        <div className="mt-5 rounded-xl bg-ink/[0.04] p-4">
          <div className="text-sm font-medium text-muted">
            Prévia · patrimônio iria para <span className="num font-semibold text-ink">{usd(preview.totalEquity)}</span>, caixa em{' '}
            <span className="num font-semibold text-ink">{pct(preview.cash.currentWeight)}</span>
          </div>
          {actions.length === 0 ? (
            <p className="mt-2 text-[15px]">Tudo continuaria dentro da banda. Nenhum ajuste seria sugerido.</p>
          ) : (
            <ul className="mt-2 grid gap-1.5">
              {actions.map((s) => (
                <li key={s.assetId} className="flex flex-wrap items-baseline gap-x-2 text-[15px]">
                  <b className={s.action === 'SELL' ? 'text-accent' : 'text-ink'}>{s.action === 'SELL' ? 'Vender' : 'Comprar'}</b>
                  <span className="num font-semibold">{usd(s.amountUsd)}</span>
                  <span>de {s.symbol}</span>
                  <span className="num text-muted">
                    ({pct(s.analysis.currentWeight)} → alvo {pct(s.analysis.targetWeight)})
                  </span>
                </li>
              ))}
            </ul>
          )}
          <Button variant="accent" className="mt-4" onClick={() => onSimulate(ids, change)} disabled={change === 0}>
            <FlaskConical size={16} /> Aplicar {pct(change, { signed: true, digits: 0 })} no painel
          </Button>
        </div>
      )}
    </Card>
  );
}
