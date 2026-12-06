import { useRef, useState } from 'react';
import { Minus, Pencil, Plus } from 'lucide-react';
import type { Asset } from '../types';
import type { PortfolioSummary, Settings } from '../types';
import { parseNumber, pct, price, qty, relativeTime, toInput, usd } from '../utils/format';
import { WeightBar } from './WeightBar';
import { TriggerBar } from './TriggerBar';

const iconBtn = 'grid h-10 w-10 place-items-center rounded-lg text-muted transition hover:bg-ink/5 hover:text-ink disabled:opacity-30';

/** Carteira em uma tabela: cada linha mostra a posição, o resultado, o peso contra a meta e as ações. */
export function PortfolioTable({
  summary,
  settings,
  onBuy,
  onSell,
  onFix,
  onPrice,
  onTakeProfit,
  onNormalize,
}: {
  summary: PortfolioSummary;
  settings: Settings;
  onBuy: (assetId: string) => void;
  onSell: (assetId: string) => void;
  onFix: (target: string) => void;
  onPrice: (assetId: string, price: number) => void;
  onTakeProfit: (assetId: string, amountUsd: number) => void;
  onNormalize: () => void;
}) {
  const scale = Math.max(
    10,
    summary.cash.currentWeight * 1.1,
    summary.cash.targetWeight + settings.tolerance + 2,
    ...summary.positions.map((p) => Math.max(p.currentWeight, p.targetWeight + settings.tolerance) * 1.1),
  );
  const c = summary.cash;
  const floor = settings.strategy === 'CASH_FLOOR';

  return (
    <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6" aria-labelledby="wallet-title">
      <h2 id="wallet-title" className="font-display text-[26px] font-semibold leading-tight">
        Carteira
      </h2>
      <p className="mt-1 text-[15px] text-muted">
        Clique na cotação para digitar o preço atual. “Embolsar” mostra quanto vender para tirar só o lucro, mantendo o valor investido.{' '}
        {floor
          ? `A régua mostra onde está o preço: na faixa azul, hora de comprar mais (queda de ${Math.round(settings.buyDipPct)}%); na verde, hora de vender o lucro (alta de ${Math.round(settings.takeProfitPct)}%).`
          : `A barra mostra quanto cada item pesa hoje; o risco vertical é a meta e a faixa azul é a margem aceita (±${pct(settings.tolerance, { digits: 0 })}).`}
      </p>
      <div className="-mx-5 mt-4 overflow-x-auto px-5 sm:-mx-6 sm:px-6">
        <table className="w-full min-w-[960px] table-fixed border-collapse text-[15px]">
          <colgroup>
            <col className="w-[9%]" />
            <col className="w-[14%]" />
            <col className="w-[10%]" />
            <col className="w-[12%]" />
            <col className="w-[10%]" />
            <col className="w-[13%]" />
            <col />
            <col className="w-[124px]" />
          </colgroup>
          <thead>
            <tr className="border-b border-line text-left text-[13px] text-muted">
              <th className="py-2 pr-3 font-medium">Ativo</th>
              <th className="px-3 py-2 text-right font-medium">Cotação</th>
              <th className="px-3 py-2 text-right font-medium">Quantidade</th>
              <th className="px-3 py-2 text-right font-medium">Preço médio</th>
              <th className="px-3 py-2 text-right font-medium">Valor</th>
              <th className="px-3 py-2 text-right font-medium">Resultado</th>
              <th className="px-3 py-2 pl-5 font-medium">{floor ? 'Comprar / vender em' : 'Peso na carteira × meta'}</th>
              <th className="py-2 pl-3 text-right font-medium">Ações</th>
            </tr>
          </thead>
          <tbody>
            {summary.positions.map((p) => {
              const a = p.asset;
              return (
                <tr key={a.id} className="border-b border-line/70">
                  <td className="py-3 pr-3">
                    <div className="font-display text-[17px] font-semibold">{a.symbol}</div>
                    <div className="text-[13px] text-muted">{a.name}</div>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <PriceCell asset={a} onSave={(v) => onPrice(a.id, v)} />
                  </td>
                  <td className="num px-3 py-3 text-right">{qty(a.quantity)}</td>
                  <td className="num px-3 py-3 text-right">{a.quantity > 0 ? price(a.avg_price) : '—'}</td>
                  <td className="num px-3 py-3 text-right font-semibold">{usd(p.value)}</td>
                  <td className={`num px-3 py-3 text-right ${p.pnl >= 0 ? 'text-gain' : 'text-loss'}`}>
                    {a.quantity > 0 ? (
                      <>
                        {usd(p.pnl, { signed: true })}
                        <div className="text-[12px]">{pct(p.pnlPct, { signed: true })}</div>
                        {p.profitUsd >= Math.max(0.01, settings.minTradeUsd / 10) && (
                          <button
                            type="button"
                            onClick={() => onTakeProfit(a.id, p.profitUsd)}
                            title={`Vender só o que subiu acima de ${price(p.profitRef)} (${a.last_sell_price && a.last_sell_price > a.avg_price ? 'última venda' : 'preço médio'})`}
                            className="mt-1 max-w-full whitespace-nowrap rounded-md bg-gain/10 px-1.5 py-1 text-[12px] font-semibold text-gain hover:bg-gain/20"
                          >
                            Embolsar {usd(p.profitUsd)}
                          </button>
                        )}
                      </>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                  <td className="py-3 pl-5 pr-4">
                    {floor ? (
                      a.quantity > 0 ? <TriggerBar p={p} settings={settings} /> : <span className="text-[13px] text-muted">Sem posição</span>
                    ) : (
                      <>
                        <WeightBar current={p.currentWeight} target={p.targetWeight} tolerance={settings.tolerance} scale={scale} outOfBand={p.outOfBand} label={a.symbol} />
                        <div className="tnum mt-1.5 text-[13px]">
                          <b className={p.outOfBand ? 'text-accent' : ''}>{pct(p.currentWeight)}</b>
                          <span className="text-muted"> de meta {pct(p.targetWeight)}</span>
                        </div>
                      </>
                    )}
                  </td>
                  <td className="py-3 pl-3">
                    <div className="flex justify-end">
                      <button type="button" className={iconBtn} onClick={() => onBuy(a.id)} aria-label={`Registrar compra de ${a.symbol}`} title="Registrar compra">
                        <Plus size={18} />
                      </button>
                      <button type="button" className={iconBtn} onClick={() => onSell(a.id)} disabled={a.quantity <= 0} aria-label={`Registrar venda de ${a.symbol}`} title="Registrar venda">
                        <Minus size={18} />
                      </button>
                      <button type="button" className={iconBtn} onClick={() => onFix(a.id)} aria-label={`Corrigir quantidade e preço médio de ${a.symbol}`} title="Corrigir quantidade / preço médio">
                        <Pencil size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            <tr>
              <td className="py-3 pr-3">
                <div className="font-display text-[17px] font-semibold">Caixa</div>
                <div className="whitespace-nowrap text-[13px] text-muted">USDC/USDT</div>
              </td>
              <td className="num px-3 py-3 text-right text-muted">$ 1,00</td>
              <td className="num px-3 py-3 text-right text-muted">—</td>
              <td className="num px-3 py-3 text-right text-muted">—</td>
              <td className="num px-3 py-3 text-right font-semibold">{usd(c.amount)}</td>
              <td className="num px-3 py-3 text-right text-muted">—</td>
              <td className="px-3 py-3 pl-5">
                {floor ? (
                  <>
                    <div className="relative h-3 rounded-full bg-ink/[0.07]" role="img" aria-label={`Caixa ${pct(c.currentWeight)}; mínimo ${pct(c.targetWeight)}`}>
                      <div
                        className={`absolute inset-y-0 left-0 rounded-full ${c.outOfBand ? 'bg-accent' : 'bg-ink/80'}`}
                        style={{ width: `${Math.min(100, (c.currentWeight / Math.max(40, c.targetWeight * 2)) * 100)}%` }}
                      />
                      <div className="absolute -inset-y-1 w-[2px] bg-ink" style={{ left: `${(c.targetWeight / Math.max(40, c.targetWeight * 2)) * 100}%` }} />
                    </div>
                    <div className="tnum mt-1.5 text-[13px]">
                      <b className={c.outOfBand ? 'text-accent' : ''}>{pct(c.currentWeight)}</b>
                      <span className="text-muted"> de mínimo {pct(c.targetWeight, { digits: 0 })}</span>
                    </div>
                  </>
                ) : (
                  <>
                    <WeightBar current={c.currentWeight} target={c.targetWeight} tolerance={settings.tolerance} scale={scale} outOfBand={c.outOfBand} label="Caixa" />
                    <div className="tnum mt-1.5 text-[13px]">
                      <b className={c.outOfBand ? 'text-accent' : ''}>{pct(c.currentWeight)}</b>
                      <span className="text-muted"> de meta {pct(c.targetWeight)}</span>
                    </div>
                  </>
                )}
              </td>
              <td className="py-3 pl-3">
                <div className="flex justify-end">
                  <button type="button" className={iconBtn} onClick={() => onFix('CASH')} aria-label="Corrigir saldo do caixa" title="Corrigir saldo do caixa">
                    <Pencil size={16} />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      {!summary.targetsConsistent && summary.positions.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-accent/10 px-4 py-3 text-[15px]">
          <span className="flex-1">
            Suas metas somam {pct(summary.targetsSum)} (ativos + caixa), e precisam somar 100%. Enquanto isso, o app usa metas proporcionais:{' '}
            {summary.positions.map((p) => `${p.asset.symbol} ${pct(p.targetWeight)}`).join(', ')}.
          </span>
          <button type="button" onClick={onNormalize} className="h-10 rounded-lg bg-ink px-4 text-sm font-semibold text-bg">
            Usar essas metas
          </button>
        </div>
      )}
    </section>
  );
}

/** Cotação editável: clique, digite o preço e pressione Enter (Esc cancela). */
function PriceCell({ asset, onSave }: { asset: Asset; onSave: (v: number) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const cancelled = useRef(false);
  const src = asset.price_source === 'SIMULATION' ? 'simulado' : asset.price_source === 'MANUAL' ? 'manual' : asset.price_source === 'API' ? 'online' : asset.price_source === 'TRADE' ? 'da compra' : 'exemplo';
  if (editing) {
    const commit = () => {
      if (cancelled.current) return;
      const v = parseNumber(value);
      if (v > 0 && Math.abs(v - asset.price) > 1e-12) onSave(v);
      setEditing(false);
    };
    return (
      <input
        autoFocus
        inputMode="decimal"
        aria-label={`Cotação de ${asset.symbol} em USD`}
        className="num h-10 w-[130px] rounded-lg border border-sky bg-surface px-2 text-right text-[15px]"
        value={value}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') {
            cancelled.current = true;
            setEditing(false);
          }
        }}
      />
    );
  }
  return (
    <button
      type="button"
      title="Clique para atualizar a cotação"
      onClick={() => {
        cancelled.current = false;
        setValue(toInput(asset.price));
        setEditing(true);
      }}
      className="group -mr-2 max-w-full rounded-lg px-2 py-1 text-right hover:bg-sky/15"
    >
      <span className="num block border-b border-dashed border-muted/50 group-hover:border-ink">{price(asset.price)}</span>
      <span className="block truncate text-[12px] text-muted">
        {src} · {relativeTime(asset.price_updated_at).replace('agora mesmo', 'agora')}
      </span>
    </button>
  );
}
