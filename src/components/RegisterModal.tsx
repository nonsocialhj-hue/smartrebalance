import { useEffect, useState, type ReactNode } from 'react';
import type { AssetClass, PortfolioState } from '../types';
import type { BuyInput, SellInput } from '../engine/portfolio';
import type { Result } from '../hooks/usePortfolio';
import { KNOWN_CRYPTO } from '../data/seed';
import { fromLocalInput, parseNumber, price as fmtPrice, qty as fmtQty, toInput, toLocalInput, usd } from '../utils/format';
import { Button, Field, Modal, Segmented, inputCls } from './ui';

/**
 * Janela única para tudo que muda a carteira:
 * Compra · Venda · Dinheiro (aporte/retirada) · Corrigir (saldo real do caixa ou posição de um ativo).
 */

export type RegisterTab = 'BUY' | 'SELL' | 'MONEY' | 'FIX';

export interface RegisterPreset {
  tab: RegisterTab;
  assetId?: string;
  amountUsd?: number;
  /** Para "Corrigir": 'CASH' ou o id do ativo. */
  fixTarget?: string;
}

export interface RegisterHandlers {
  buy: (input: BuyInput) => Result;
  sell: (input: SellInput) => Result;
  money: (kind: 'DEPOSIT' | 'WITHDRAWAL', amount: number, note: string, date: string) => Result;
  fixCash: (balance: number, date: string, note: string) => Result;
  fixPosition: (assetId: string, quantity: number, avg: number, date: string, note: string) => Result;
}

const TABS: { value: RegisterTab; label: string }[] = [
  { value: 'BUY', label: 'Compra' },
  { value: 'SELL', label: 'Venda' },
  { value: 'MONEY', label: 'Aporte / retirada' },
  { value: 'FIX', label: 'Corrigir saldo' },
];

const NEW = '__new__';

export function RegisterModal({
  preset,
  onClose,
  state,
  handlers,
}: {
  preset: RegisterPreset | null;
  onClose: () => void;
  state: PortfolioState;
  handlers: RegisterHandlers;
}) {
  const [tab, setTab] = useState<RegisterTab>('BUY');
  useEffect(() => {
    if (preset) setTab(preset.tab);
  }, [preset]);
  if (!preset) return null;
  const p = preset.tab === tab ? preset : { tab };

  return (
    <Modal open title="Registrar" onClose={onClose} size="lg">
      <div className="mb-5">
        <Segmented ariaLabel="Tipo de registro" value={tab} onChange={setTab} options={TABS} />
      </div>
      {tab === 'BUY' && <BuyForm key={`b${JSON.stringify(p)}`} state={state} preset={p} onSubmit={handlers.buy} onDone={onClose} />}
      {tab === 'SELL' && <SellForm key={`s${JSON.stringify(p)}`} state={state} preset={p} onSubmit={handlers.sell} onDone={onClose} />}
      {tab === 'MONEY' && <MoneyForm state={state} onSubmit={handlers.money} onDone={onClose} />}
      {tab === 'FIX' && <FixForm key={`f${JSON.stringify(p)}`} state={state} preset={p} handlers={handlers} onDone={onClose} />}
    </Modal>
  );
}

// ---------- peças comuns ----------

function Form({ children, onSubmit, submitLabel, error }: { children: ReactNode; onSubmit: () => void; submitLabel: string; error: string | null }) {
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      {children}
      {error && <p className="rounded-lg bg-loss/10 px-3 py-2 text-sm font-medium text-loss">{error}</p>}
      <Button type="submit" variant="primary" className="mt-1 w-full sm:ml-auto sm:w-auto">
        {submitLabel}
      </Button>
    </form>
  );
}

function DateInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Field label="Quando" hint="Deixe como está se foi agora.">
      <input type="datetime-local" className={inputCls} value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

function Summary({ children }: { children: ReactNode }) {
  return <div className="rounded-xl bg-sky/[0.12] p-4 text-[15px] leading-relaxed">{children}</div>;
}

// ---------- Compra ----------

function BuyForm({
  state,
  preset,
  onSubmit,
  onDone,
}: {
  state: PortfolioState;
  preset: RegisterPreset;
  onSubmit: RegisterHandlers['buy'];
  onDone: () => void;
}) {
  const first = preset.assetId ?? state.assets[0]?.id ?? NEW;
  const a0 = state.assets.find((a) => a.id === first);
  const [assetId, setAssetId] = useState(first);
  const [symbol, setSymbol] = useState('');
  const [name, setName] = useState('');
  const [providerId, setProviderId] = useState('');
  const [assetClass, setAssetClass] = useState<AssetClass>('CRYPTO');
  const freeRoom = Math.max(0, 100 - state.settings.cashTarget - state.assets.reduce((t, a) => t + a.target_weight, 0));
  const [target, setTarget] = useState(toInput(Math.round(freeRoom * 100) / 100) || '0');
  const [mode, setMode] = useState<'USD' | 'QTY'>('USD');
  const [amount, setAmount] = useState(preset.amountUsd ? toInput(Math.round(preset.amountUsd * 100) / 100) : '');
  const [unit, setUnit] = useState(a0 ? toInput(a0.price) : '');
  const [funding, setFunding] = useState<'CASH' | 'DEPOSIT'>(state.cash.amount > 0 ? 'CASH' : 'DEPOSIT');
  const [date, setDate] = useState(toLocalInput());
  const [error, setError] = useState<string | null>(null);

  const asset = state.assets.find((a) => a.id === assetId);
  const isNew = assetId === NEW;
  const p = parseNumber(unit);
  const amt = parseNumber(amount);
  const quantity = mode === 'QTY' ? amt : amt / p;
  const total = mode === 'USD' ? amt : amt * p;
  const valid = quantity > 0 && total > 0 && p > 0 && Number.isFinite(quantity);
  const sym = isNew ? symbol || 'novo ativo' : asset?.symbol ?? '';
  const newAvg = asset && valid ? (asset.quantity * asset.avg_price + total) / (asset.quantity + quantity) : p;

  const submit = () => {
    setError(null);
    if (isNew && !symbol) return setError('Informe o ticker do novo ativo.');
    if (!valid) return setError('Preencha o valor (ou quantidade) e o preço pago.');
    const t = parseNumber(target);
    const res = onSubmit({
      assetId: isNew ? undefined : assetId,
      newAsset: isNew
        ? { symbol, name: name || symbol, provider_id: providerId || symbol.toLowerCase(), asset_class: assetClass, target_weight: Number.isFinite(t) ? t : 0 }
        : undefined,
      quantity,
      price: p,
      funding,
      date: fromLocalInput(date),
    });
    if (res.ok) onDone();
    else setError(res.error);
  };

  return (
    <Form onSubmit={submit} submitLabel="Salvar compra" error={error}>
      <Field label="Ativo">
        <select
          className={inputCls}
          value={assetId}
          onChange={(e) => {
            setAssetId(e.target.value);
            const a = state.assets.find((x) => x.id === e.target.value);
            setUnit(a ? toInput(a.price) : '');
          }}
        >
          {state.assets.map((a) => (
            <option key={a.id} value={a.id}>
              {a.symbol} · {a.name}
            </option>
          ))}
          <option value={NEW}>+ Novo ativo (digite o ticker abaixo)</option>
        </select>
      </Field>

      {isNew && (
        <div className="grid gap-4 rounded-xl border border-line p-4 sm:grid-cols-2">
          <Field label="Ticker" hint="Ex.: AVAX, ARB, PETR4">
            <input
              className={inputCls}
              value={symbol}
              onChange={(e) => {
                const s = e.target.value.toUpperCase().replace(/[^A-Z0-9.\-]/g, '').slice(0, 12);
                setSymbol(s);
                const k = KNOWN_CRYPTO[s];
                if (k && assetClass === 'CRYPTO') {
                  setName(k.name);
                  setProviderId(k.id);
                }
              }}
            />
          </Field>
          <Field label="Nome">
            <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Tipo">
            <select className={inputCls} value={assetClass} onChange={(e) => setAssetClass(e.target.value as AssetClass)}>
              <option value="CRYPTO">Cripto</option>
              <option value="STOCK_BR">Ação BR (preço manual)</option>
              <option value="STOCK_US">Ação US (preço manual)</option>
            </select>
          </Field>
          {state.settings.strategy === 'TARGETS' && (
            <Field label="Meta na carteira (%)" hint={freeRoom > 0 ? `Sugerido: o espaço livre na regra ${Math.round(100 - state.settings.cashTarget)}/${Math.round(state.settings.cashTarget)}.` : 'Os outros ativos já ocupam a meta; ajuste em Configurações → Regras.'}>
              <input className={inputCls} inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} />
            </Field>
          )}
          {assetClass === 'CRYPTO' && (
            <Field label="ID na CoinGecko" hint="Aparece na URL da moeda no site da CoinGecko.">
              <input className={inputCls} value={providerId} onChange={(e) => setProviderId(e.target.value.trim())} placeholder={symbol.toLowerCase()} />
            </Field>
          )}
        </div>
      )}

      <div className="grid gap-4 rounded-xl border-2 border-sky/60 p-4 sm:grid-cols-2">
        <Field label="Preço de compra por unidade (USD)" hint={asset ? `Cotação no app: ${fmtPrice(asset.price)}` : 'O preço de 1 moeda na hora da compra'}>
          <input className={inputCls + ' font-semibold'} inputMode="decimal" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="Ex.: 195,50" />
        </Field>
        <Field label={mode === 'USD' ? 'Quanto gastou no total (USD)' : `Quantidade de ${sym} comprada`}>
          <input className={inputCls} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={mode === 'USD' ? '500,00' : '2,5'} />
          <button
            type="button"
            className="mt-1 text-[13px] font-medium text-ink underline decoration-sky decoration-2 underline-offset-4"
            onClick={() => {
              setMode(mode === 'USD' ? 'QTY' : 'USD');
              setAmount(valid ? toInput(mode === 'USD' ? quantity : total) : '');
            }}
          >
            {mode === 'USD' ? 'Prefiro informar a quantidade' : 'Prefiro informar o valor em $'}
          </button>
        </Field>
      </div>
      <DateInput value={date} onChange={setDate} />

      <Field label="Dinheiro saiu de onde?">
        <Segmented
          ariaLabel="Origem"
          value={funding}
          onChange={setFunding}
          options={[
            { value: 'CASH', label: `Do caixa (${usd(state.cash.amount)})` },
            { value: 'DEPOSIT', label: 'Dinheiro novo' },
          ]}
        />
      </Field>

      {!valid && (amount || unit) && (
        <p className="text-[14px] text-muted">Preencha o preço por unidade e {mode === 'USD' ? 'o valor gasto' : 'a quantidade'} para ver o resumo.</p>
      )}
      {valid && (
        <Summary>
          Comprando <b className="num">{fmtQty(quantity)} {sym}</b> por <b className="num">{usd(total)}</b>.
          <br />
          Preço médio fica em <b className="num">{fmtPrice(newAvg)}</b>
          {funding === 'CASH' ? (
            <>
              {' '}e o caixa vai para <b className={`num ${state.cash.amount - total < 0 ? 'text-loss' : ''}`}>{usd(state.cash.amount - total)}</b>.
            </>
          ) : (
            '; o caixa não muda.'
          )}
        </Summary>
      )}
    </Form>
  );
}

// ---------- Venda ----------

function SellForm({
  state,
  preset,
  onSubmit,
  onDone,
}: {
  state: PortfolioState;
  preset: RegisterPreset;
  onSubmit: RegisterHandlers['sell'];
  onDone: () => void;
}) {
  const options = state.assets.filter((a) => a.quantity > 0);
  const first = preset.assetId ?? options[0]?.id ?? '';
  const a0 = state.assets.find((a) => a.id === first);
  const [assetId, setAssetId] = useState(first);
  const [mode, setMode] = useState<'USD' | 'QTY'>(preset.amountUsd ? 'USD' : 'QTY');
  const [amount, setAmount] = useState(preset.amountUsd ? toInput(Math.round(preset.amountUsd * 100) / 100) : '');
  const [unit, setUnit] = useState(a0 ? toInput(a0.price) : '');
  const [withdraw, setWithdraw] = useState(false);
  const [date, setDate] = useState(toLocalInput());
  const [error, setError] = useState<string | null>(null);

  const asset = state.assets.find((a) => a.id === assetId);
  if (!asset) return <p className="text-muted">Você não tem ativos para vender.</p>;
  const p = parseNumber(unit);
  const amt = parseNumber(amount);
  const quantity = mode === 'QTY' ? amt : amt / p;
  const valid = quantity > 0 && p > 0 && Number.isFinite(quantity);
  const total = quantity * p;
  const realized = (p - asset.avg_price) * quantity;

  const submit = () => {
    setError(null);
    if (!valid) return setError('Preencha a quantidade (ou valor) e o preço de venda.');
    const res = onSubmit({ assetId, quantity, price: p, destination: withdraw ? 'WITHDRAW' : 'CASH', date: fromLocalInput(date) });
    if (res.ok) onDone();
    else setError(res.error);
  };

  return (
    <Form onSubmit={submit} submitLabel="Salvar venda" error={error}>
      <Field label="Ativo" hint={`Você tem ${fmtQty(asset.quantity)} ${asset.symbol} · preço médio ${fmtPrice(asset.avg_price)}`}>
          <select
            className={inputCls}
            value={assetId}
            onChange={(e) => {
              setAssetId(e.target.value);
              const a = state.assets.find((x) => x.id === e.target.value);
              setUnit(a ? toInput(a.price) : '');
            }}
          >
            {options.map((a) => (
              <option key={a.id} value={a.id}>
                {a.symbol} · {a.name}
              </option>
            ))}
          </select>
        </Field>
      <div className="grid gap-4 rounded-xl border-2 border-accent/50 p-4 sm:grid-cols-2">
        <Field label="Preço de venda por unidade (USD)" hint={`Cotação no app: ${fmtPrice(asset.price)}`}>
          <input className={inputCls + ' font-semibold'} inputMode="decimal" value={unit} onChange={(e) => setUnit(e.target.value)} />
        </Field>
        <Field label={mode === 'QTY' ? `Quantos ${asset.symbol} vendeu` : 'Quanto recebeu (USD)'}>
          <input className={inputCls} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <div className="mt-1 flex gap-4 text-[13px] font-medium">
            <button
              type="button"
              className="underline decoration-sky decoration-2 underline-offset-4"
              onClick={() => {
                setMode(mode === 'QTY' ? 'USD' : 'QTY');
                setAmount(valid ? toInput(mode === 'QTY' ? total : quantity) : '');
              }}
            >
              {mode === 'QTY' ? 'Informar em $' : 'Informar quantidade'}
            </button>
            <button
              type="button"
              className="underline decoration-sky decoration-2 underline-offset-4"
              onClick={() => {
                setMode('QTY');
                setAmount(toInput(asset.quantity));
              }}
            >
              Vendi tudo
            </button>
          </div>
        </Field>
      </div>
      <DateInput value={date} onChange={setDate} />
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px]">
        <input type="checkbox" checked={withdraw} onChange={(e) => setWithdraw(e.target.checked)} className="h-5 w-5 accent-[rgb(var(--accent))]" />
        Tirei esse dinheiro da corretora (não fica no caixa)
      </label>
      {valid && (
        <Summary>
          Vendendo <b className="num">{fmtQty(quantity)} {asset.symbol}</b> por <b className="num">{usd(total)}</b>.
          <br />
          Fica em {asset.symbol}: <b className="num">{usd(Math.max(0, asset.quantity - quantity) * p)}</b>{' '}
          <span className="text-muted">
            (você investiu <span className="num">{usd(asset.quantity * asset.avg_price)}</span>)
          </span>
          <br />
          <span className="text-muted">
            Lucro contábil desta venda, pelo preço médio:{' '}
            <b className={`num ${realized >= 0 ? 'text-gain' : 'text-loss'}`}>{usd(realized, { signed: true })}</b>
          </span>
          <br />
          {withdraw ? 'O valor sai da carteira.' : <>O caixa vai para <b className="num">{usd(state.cash.amount + total)}</b>.</>}
        </Summary>
      )}
    </Form>
  );
}

// ---------- Aporte / retirada ----------

function MoneyForm({ state, onSubmit, onDone }: { state: PortfolioState; onSubmit: RegisterHandlers['money']; onDone: () => void }) {
  const [kind, setKind] = useState<'DEPOSIT' | 'WITHDRAWAL'>('DEPOSIT');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(toLocalInput());
  const [error, setError] = useState<string | null>(null);
  const v = parseNumber(amount);
  const submit = () => {
    setError(null);
    if (!(v > 0)) return setError('Informe um valor maior que zero.');
    const res = onSubmit(kind, v, note.trim(), fromLocalInput(date));
    if (res.ok) onDone();
    else setError(res.error);
  };
  return (
    <Form onSubmit={submit} submitLabel={kind === 'DEPOSIT' ? 'Salvar aporte' : 'Salvar retirada'} error={error}>
      <Segmented
        ariaLabel="Entrada ou saída"
        value={kind}
        onChange={setKind}
        options={[
          { value: 'DEPOSIT', label: 'Coloquei dinheiro' },
          { value: 'WITHDRAWAL', label: 'Tirei dinheiro' },
        ]}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Valor (USD)" hint={`Caixa hoje: ${usd(state.cash.amount)}`}>
          <input className={inputCls} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="1.000,00" />
        </Field>
        <DateInput value={date} onChange={setDate} />
      </div>
      <Field label="Observação (opcional)">
        <input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {v > 0 && (
        <Summary>
          O caixa vai para <b className="num">{usd(state.cash.amount + (kind === 'DEPOSIT' ? v : -v))}</b>.
        </Summary>
      )}
    </Form>
  );
}

// ---------- Corrigir saldo ----------

function FixForm({
  state,
  preset,
  handlers,
  onDone,
}: {
  state: PortfolioState;
  preset: RegisterPreset;
  handlers: RegisterHandlers;
  onDone: () => void;
}) {
  const [target, setTarget] = useState(preset.fixTarget ?? 'CASH');
  const asset = state.assets.find((a) => a.id === target);
  const [cash, setCash] = useState(toInput(Math.round(state.cash.amount * 100) / 100));
  const [quantity, setQuantity] = useState(asset ? toInput(asset.quantity) : '');
  const [avg, setAvg] = useState(asset ? toInput(asset.avg_price) : '');
  const [date, setDate] = useState(toLocalInput());
  const [error, setError] = useState<string | null>(null);

  const choose = (t: string) => {
    setTarget(t);
    const a = state.assets.find((x) => x.id === t);
    setQuantity(a ? toInput(a.quantity) : '');
    setAvg(a ? toInput(a.avg_price) : '');
    setError(null);
  };

  const c = parseNumber(cash);
  const q = parseNumber(quantity);
  const pm = parseNumber(avg);

  const submit = () => {
    setError(null);
    let res: Result;
    if (target === 'CASH') {
      if (!(c >= 0)) return setError('Informe o saldo.');
      res = handlers.fixCash(c, fromLocalInput(date), '');
    } else {
      if (!(q >= 0)) return setError('Informe a quantidade.');
      if (q > 0 && !(pm > 0)) return setError('Informe o preço médio.');
      res = handlers.fixPosition(target, q, pm > 0 ? pm : 0, fromLocalInput(date), '');
    }
    if (res.ok) onDone();
    else setError(res.error);
  };

  return (
    <Form onSubmit={submit} submitLabel="Salvar correção" error={error}>
      <p className="text-[15px] text-muted">Use quando o app não bate com o que aparece na sua corretora. Digite o valor certo; o app registra a correção no histórico.</p>
      <Field label="O que corrigir">
        <select className={inputCls} value={target} onChange={(e) => choose(e.target.value)}>
          <option value="CASH">Caixa (USDC/USDT)</option>
          {state.assets.map((a) => (
            <option key={a.id} value={a.id}>
              {a.symbol} · quantidade e preço médio
            </option>
          ))}
        </select>
      </Field>
      {target === 'CASH' ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Saldo real do caixa (USD)" hint={`No app: ${usd(state.cash.amount)}`}>
            <input className={inputCls} inputMode="decimal" value={cash} onChange={(e) => setCash(e.target.value)} />
          </Field>
          <DateInput value={date} onChange={setDate} />
        </div>
      ) : asset ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={`Quantidade de ${asset.symbol}`} hint={`No app: ${fmtQty(asset.quantity)}`}>
            <input className={inputCls} inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </Field>
          <Field label="Preço médio (USD)" hint={`No app: ${fmtPrice(asset.avg_price)}`}>
            <input className={inputCls} inputMode="decimal" value={avg} onChange={(e) => setAvg(e.target.value)} />
          </Field>
          <DateInput value={date} onChange={setDate} />
        </div>
      ) : null}
      {target === 'CASH' && Number.isFinite(c) && Math.abs(c - state.cash.amount) >= 0.005 && (
        <Summary>
          Diferença de <b className={`num ${c > state.cash.amount ? 'text-gain' : 'text-loss'}`}>{usd(c - state.cash.amount, { signed: true })}</b>, contada como{' '}
          {c > state.cash.amount ? 'dinheiro colocado' : 'dinheiro retirado'}.
        </Summary>
      )}
    </Form>
  );
}
