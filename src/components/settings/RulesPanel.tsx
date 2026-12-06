import { useEffect, useState } from 'react';
import { Trash2, Wand2 } from 'lucide-react';
import type { Asset, AssetClass, PortfolioState, Settings } from '../../types';
import { normalizeTargets } from '../../engine/rebalance';
import { parseNumber, pct } from '../../utils/format';
import { Button, Card, Field, SectionTitle, inputCls } from '../ui';

const fmtIn = (n: number) => String(+n.toFixed(4)).replace('.', ',');

/** Escolha de estratégia e suas regras. */
export function RulesPanel({ settings, onSave }: { settings: Settings; onSave: (s: Partial<Settings>) => void }) {
  const [cash, setCash] = useState(fmtIn(settings.cashTarget));
  const [minTrade, setMinTrade] = useState(fmtIn(settings.minTradeUsd));
  useEffect(() => setCash(fmtIn(settings.cashTarget)), [settings.cashTarget]);
  useEffect(() => setMinTrade(fmtIn(settings.minTradeUsd)), [settings.minTradeUsd]);
  const floor = settings.strategy === 'CASH_FLOOR';

  const commitCash = () => {
    const v = parseNumber(cash);
    if (Number.isFinite(v) && v >= 0 && v <= 100) onSave({ cashTarget: v });
    else setCash(fmtIn(settings.cashTarget));
  };
  const commitMin = () => {
    const v = parseNumber(minTrade);
    if (Number.isFinite(v) && v >= 0) onSave({ minTradeUsd: v });
    else setMinTrade(fmtIn(settings.minTradeUsd));
  };

  const Choice = ({ label, value, options, onPick, suffix }: { label: string; value: number; options: number[]; onPick: (v: number) => void; suffix: string }) => (
    <div className="flex flex-wrap items-center gap-2 text-[15px]">
      <span className="min-w-[230px]">{label}</span>
      {options.map((v) => (
        <Button key={v} size="sm" variant={value === v ? 'primary' : 'outline'} onClick={() => onPick(v)}>
          {v}%
        </Button>
      ))}
      <span className="text-[13px] text-muted">{suffix}</span>
    </div>
  );

  return (
    <Card className="p-4 sm:p-6">
      <SectionTitle title="Estratégia" sub="Como o app decide quando sugerir comprar ou vender." />
      <div className="grid gap-3 sm:grid-cols-2">
        {[
          { id: 'CASH_FLOOR' as const, title: 'Caixa mínimo (recomendado)', text: 'Sem meta por moeda. Guarda um caixa mínimo, vende o lucro nas altas e compra nas quedas.' },
          { id: 'TARGETS' as const, title: 'Metas por moeda', text: 'Cada moeda tem um peso fixo na carteira, e o app rebalanceia quando ela foge da meta.' },
        ].map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => onSave({ strategy: o.id })}
            aria-pressed={settings.strategy === o.id}
            className={`rounded-xl border-2 p-4 text-left transition ${settings.strategy === o.id ? 'border-ink bg-ink/[0.04]' : 'border-line hover:border-muted'}`}
          >
            <div className="font-display text-lg font-semibold">{o.title}</div>
            <div className="mt-1 text-[14px] text-muted">{o.text}</div>
          </button>
        ))}
      </div>

      <div className="mt-6 grid gap-5 sm:grid-cols-2">
        <Field label={floor ? 'Caixa mínimo (%)' : 'Meta de caixa (%)'} hint={floor ? 'Reserva para comprar nas quedas. Se ficar abaixo, o app sugere vender lucro para repor.' : `Ativos ficam com ${pct(100 - (parseNumber(cash) || 0))} do patrimônio.`}>
          <input className={inputCls} inputMode="decimal" value={cash} onChange={(e) => setCash(e.target.value)} onBlur={commitCash} onKeyDown={(e) => e.key === 'Enter' && commitCash()} />
        </Field>
        <Field label="Operação mínima (USD)" hint="Sugestões menores que isso não aparecem.">
          <input className={inputCls} inputMode="decimal" value={minTrade} onChange={(e) => setMinTrade(e.target.value)} onBlur={commitMin} onKeyDown={(e) => e.key === 'Enter' && commitMin()} />
        </Field>
      </div>

      {floor ? (
        <div className="mt-5 grid gap-4 rounded-xl border border-line p-4">
          <Choice label="Vender o lucro quando subir" value={settings.takeProfitPct} options={[10, 15, 20, 30, 50]} onPick={(v) => onSave({ takeProfitPct: v })} suffix="acima do preço médio (ou da última venda)" />
          <Choice label="Comprar mais quando cair" value={settings.buyDipPct} options={[5, 10, 15, 20, 30]} onPick={(v) => onSave({ buyDipPct: v })} suffix="abaixo do preço médio (ou da última compra)" />
          <Choice label="Usar no máximo, por compra" value={settings.maxCashPerBuyPct} options={[25, 50, 75, 100]} onPick={(v) => onSave({ maxCashPerBuyPct: v })} suffix="do caixa disponível" />
          <p className="text-[13px] text-muted">
            Na venda, o app sugere vender só o que subiu, mantendo o valor investido. Na compra, sugere repor o valor que a moeda perdeu, sem passar do limite de caixa por compra.
          </p>
        </div>
      ) : (
        <div className="mt-5 grid gap-5">
          <div>
            <div className="mb-1 flex items-baseline justify-between">
              <span className="text-sm font-medium">Margem aceita</span>
              <span className="num font-display text-lg font-semibold">±{pct(settings.tolerance)}</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={10}
              step={0.5}
              value={settings.tolerance}
              onChange={(e) => onSave({ tolerance: Number(e.target.value) })}
              className="h-11 w-full accent-[rgb(var(--accent))]"
              aria-label="Margem aceita em pontos percentuais"
            />
            <span className="text-[13px] text-muted">Ex.: meta de 20% com margem de ±3% aceita de 17% a 23% sem pedir ajuste.</span>
          </div>
          <div className="rounded-xl border border-line p-4">
            <label className="flex min-h-11 cursor-pointer items-center gap-3">
              <input type="checkbox" checked={settings.takeProfitEnabled} onChange={(e) => onSave({ takeProfitEnabled: e.target.checked })} className="h-5 w-5 accent-[rgb(var(--accent))]" />
              <span className="font-medium">Também avisar para realizar lucro</span>
            </label>
            {settings.takeProfitEnabled && (
              <Choice label="Quando uma moeda subir" value={settings.takeProfitPct} options={[10, 20, 30, 50]} onPick={(v) => onSave({ takeProfitPct: v })} suffix="acima do preço médio" />
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

/** Metas individuais por ativo + metadados (nome, classe, ID no provedor). */
export function TargetsEditor({
  state,
  onSave,
  onRemove,
}: {
  state: PortfolioState;
  onSave: (assets: Asset[]) => void;
  onRemove: (assetId: string) => void;
}) {
  const [draft, setDraft] = useState<Asset[]>(state.assets);
  const [inputs, setInputs] = useState<Record<string, string>>({});
  useEffect(() => {
    setDraft(state.assets);
    setInputs(Object.fromEntries(state.assets.map((a) => [a.id, fmtIn(a.target_weight)])));
  }, [state.assets]);

  const cashT = state.settings.cashTarget;
  const floor = state.settings.strategy === 'CASH_FLOOR';
  const sum = draft.reduce((s, a) => s + (a.target_weight || 0), 0);
  const total = sum + cashT;
  const ok = Math.abs(total - 100) < 0.01;
  const dirty = JSON.stringify(draft) !== JSON.stringify(state.assets);

  const patch = (id: string, p: Partial<Asset>) => setDraft((d) => d.map((a) => (a.id === id ? { ...a, ...p } : a)));

  return (
    <Card className="p-4 sm:p-6">
      <SectionTitle
        title={floor ? 'Moedas cadastradas' : 'Meta de cada ativo'}
        sub={floor ? 'Nome e ID na CoinGecko de cada moeda. Para remover, a posição precisa estar zerada.' : 'Quanto cada ativo deve representar da carteira. Ativos + caixa precisam somar 100%.'}
      />
      {draft.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line p-6 text-center text-muted">Nenhum ativo. Registre uma compra para criar o primeiro.</p>
      ) : (
        <ul className="grid gap-3">
          {draft.map((a) => (
            <li key={a.id} className={`grid gap-3 rounded-xl border border-line p-3 sm:items-end ${floor ? 'sm:grid-cols-[90px_minmax(0,1fr)_minmax(0,1fr)_140px_auto]' : 'sm:grid-cols-[90px_minmax(0,1fr)_minmax(0,1fr)_140px_110px_auto]'}`}>
              <div className="font-display text-lg font-semibold sm:pb-2">{a.symbol}</div>
              <Field label="Nome">
                <input className={inputCls} value={a.name} onChange={(e) => patch(a.id, { name: e.target.value })} />
              </Field>
              <Field label={a.asset_class === 'CRYPTO' ? 'ID CoinGecko' : 'Código no provedor'}>
                <input className={inputCls} value={a.provider_id} onChange={(e) => patch(a.id, { provider_id: e.target.value.trim() })} />
              </Field>
              <Field label="Classe">
                <select className={inputCls} value={a.asset_class} onChange={(e) => patch(a.id, { asset_class: e.target.value as AssetClass })}>
                  <option value="CRYPTO">Cripto</option>
                  <option value="STOCK_BR">Ação BR</option>
                  <option value="STOCK_US">Ação US</option>
                </select>
              </Field>
              {!floor && (
              <Field label="Meta (%)">
                <input
                  className={inputCls}
                  inputMode="decimal"
                  value={inputs[a.id] ?? ''}
                  onChange={(e) => {
                    setInputs((x) => ({ ...x, [a.id]: e.target.value }));
                    const v = parseNumber(e.target.value);
                    if (Number.isFinite(v) && v >= 0) patch(a.id, { target_weight: v });
                  }}
                />
              </Field>
              )}
              <Button
                variant="ghost"
                className="sm:mb-0"
                aria-label={`Remover ${a.symbol}`}
                title={a.quantity > 0 ? 'Venda toda a posição antes de remover' : 'Remover ativo'}
                disabled={a.quantity > 0}
                onClick={() => onRemove(a.id)}
              >
                <Trash2 size={17} />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        {!floor && (
          <>
        <div className={`num rounded-lg px-3 py-2 text-[15px] ${ok ? 'bg-ink/[0.05]' : 'bg-accent/15 text-ink'}`}>
          Ativos {pct(sum, { digits: 2 })} + Caixa {pct(cashT, { digits: 2 })} = <b>{pct(total, { digits: 2 })}</b>
        </div>
        <Button
          onClick={() => {
            const n = normalizeTargets(draft, cashT);
            setDraft(n);
            setInputs(Object.fromEntries(n.map((a) => [a.id, fmtIn(a.target_weight)])));
          }}
          disabled={draft.length === 0}
        >
          <Wand2 size={16} /> Normalizar para {pct(100 - cashT, { digits: 0 })}
        </Button>
          </>
        )}
        <div className="ml-auto flex gap-2">
          <Button
            onClick={() => {
              setDraft(state.assets);
              setInputs(Object.fromEntries(state.assets.map((a) => [a.id, fmtIn(a.target_weight)])));
            }}
            disabled={!dirty}
          >
            Descartar
          </Button>
          <Button variant="primary" onClick={() => onSave(draft)} disabled={!dirty}>
            {floor ? 'Salvar' : 'Salvar metas'}
          </Button>
        </div>
      </div>
      {!ok && !floor && <p className="mt-2 text-sm text-muted">A soma precisa fechar 100%. “Normalizar” mantém a proporção entre os ativos e ajusta o total.</p>}
    </Card>
  );
}
