import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { PortfolioState } from '../types';
import { poolTokensNeedingPrice, tokenPrice } from '../engine/pools';
import { parseNumber, pct, price as fmtPrice, relativeTime, toInput } from '../utils/format';
import { Button, Modal, inputCls } from './ui';

const SOURCE = { API: 'online', MANUAL: 'manual', SIMULATION: 'simulado', SEED: 'exemplo', TRADE: 'da compra' } as const;

/** Atualiza as cotações de todos os ativos de uma vez, à mão, ou tenta buscar online. */
export function PriceModal({
  open,
  onClose,
  state,
  onSave,
  onSaveTokens,
  onFetch,
}: {
  open: boolean;
  onClose: () => void;
  state: PortfolioState;
  onSave: (prices: { assetId: string; price: number }[]) => void;
  onSaveTokens: (prices: { providerId: string; price: number }[]) => void;
  onFetch: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const tokens = poolTokensNeedingPrice(state);
  useEffect(() => {
    if (open) {
      setValues({
        ...Object.fromEntries(state.assets.map((a) => [a.id, toInput(a.price)])),
        ...Object.fromEntries(tokens.map((t) => [`tok:${t.provider_id.toLowerCase()}`, toInput(tokenPrice(state, t).price)])),
      });
      setError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const changed = state.assets
    .map((a) => ({ a, v: parseNumber(values[a.id] ?? '') }))
    .filter(({ a, v }) => Number.isFinite(v) && v > 0 && Math.abs(v - a.price) > 1e-12);

  const changedTokens = tokens
    .map((t) => ({ t, v: parseNumber(values[`tok:${t.provider_id.toLowerCase()}`] ?? '') }))
    .filter(({ t, v }) => Number.isFinite(v) && v > 0 && Math.abs(v - tokenPrice(state, t).price) > 1e-12);
  const changedCount = changed.length + changedTokens.length;

  const save = () => {
    const bad = state.assets.find((a) => {
      const v = parseNumber(values[a.id] ?? '');
      return !(v > 0);
    });
    if (bad) return setError(`Cotação de ${bad.symbol} inválida.`);
    onSave(changed.map(({ a, v }) => ({ assetId: a.id, price: v })));
    onSaveTokens(changedTokens.map(({ t, v }) => ({ providerId: t.provider_id, price: v })));
    onClose();
  };

  const offline = state.priceStatus.state === 'error';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Atualizar cotações"
      size="lg"
      footer={
        <>
          <Button className="mr-auto" onClick={onFetch} disabled={state.priceStatus.state === 'loading' || !!state.simulation}>
            <RefreshCw size={16} className={state.priceStatus.state === 'loading' ? 'animate-spin' : ''} /> Tentar buscar online
          </Button>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={save} disabled={changedCount === 0}>
            Salvar {changedCount > 0 ? `${changedCount} ${changedCount === 1 ? 'cotação' : 'cotações'}` : ''}
          </Button>
        </>
      }
    >
      <p className="mb-4 text-[15px] text-muted">
        Digite o preço atual de cada moeda (em USD), como aparece na sua corretora. O lucro e o “O que fazer agora” são recalculados ao salvar.
      </p>
      {offline && state.priceStatus.message && (
        <p className="mb-4 rounded-lg bg-accent/10 px-3 py-2 text-sm">A busca online não está disponível aqui. Use os campos abaixo.</p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <ul className="divide-y divide-line">
          {state.assets.map((a, i) => {
            const v = parseNumber(values[a.id] ?? '');
            const ch = v > 0 && a.price > 0 ? (v / a.price - 1) * 100 : 0;
            return (
              <li key={a.id} className="grid grid-cols-[72px_minmax(0,1fr)_minmax(0,180px)] items-center gap-3 py-3">
                <div>
                  <div className="font-display text-[17px] font-semibold">{a.symbol}</div>
                </div>
                <div className="text-[13px] leading-tight text-muted">
                  <span className="num">{fmtPrice(a.price)}</span> · {SOURCE[a.price_source]} {relativeTime(a.price_updated_at)}
                  {Math.abs(ch) >= 0.01 && (
                    <span className={`num ml-1 font-semibold ${ch > 0 ? 'text-gain' : 'text-loss'}`}>{pct(ch, { signed: true })}</span>
                  )}
                </div>
                <input
                  className={inputCls + ' num text-right'}
                  inputMode="decimal"
                  aria-label={`Cotação de ${a.symbol} em USD`}
                  value={values[a.id] ?? ''}
                  autoFocus={i === 0}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setValues((x) => ({ ...x, [a.id]: e.target.value }))}
                />
              </li>
            );
          })}
        </ul>
        {tokens.length > 0 && (
          <>
            <p className="mt-4 text-sm font-medium">Tokens usados nas pools</p>
            <ul className="divide-y divide-line">
              {tokens.map((t) => {
                const key = `tok:${t.provider_id.toLowerCase()}`;
                const cur = tokenPrice(state, t);
                return (
                  <li key={key} className="grid grid-cols-[72px_minmax(0,1fr)_minmax(0,180px)] items-center gap-3 py-3">
                    <div className="font-display text-[17px] font-semibold">{t.symbol}</div>
                    <div className="text-[13px] leading-tight text-muted">
                      <span className="num">{cur.price > 0 ? fmtPrice(cur.price) : 'sem cotação'}</span> · {relativeTime(cur.updated_at)}
                    </div>
                    <input
                      className={inputCls + ' num text-right'}
                      inputMode="decimal"
                      aria-label={`Cotação de ${t.symbol} em USD`}
                      value={values[key] ?? ''}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => setValues((x) => ({ ...x, [key]: e.target.value }))}
                    />
                  </li>
                );
              })}
            </ul>
          </>
        )}
        {error && <p className="mt-2 text-sm font-medium text-loss">{error}</p>}
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}
