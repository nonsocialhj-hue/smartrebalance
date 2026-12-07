import { useState, type ReactNode } from 'react';
import type { PoolNetwork, PoolProtocol, PortfolioState } from '../types';
import type { Result } from '../hooks/usePortfolio';
import type { NewPoolInput, PoolAmounts } from '../engine/pools';
import { KNOWN_POOL_TOKENS, NETWORKS, PROTOCOLS, PROTOCOL_NETWORKS, analyzePool, isStable, poolName, tokenPrice } from '../engine/pools';
import { ratioBPerA } from '../engine/poolMath';
import { fromLocalInput, parseNumber, pct, price as fmtPrice, qty, toInput, toLocalInput, usd } from '../utils/format';
import { Button, Field, Modal, Segmented, inputCls } from './ui';

export type PoolAction = 'NEW' | 'DEPOSIT' | 'WITHDRAW' | 'FEES' | 'SYNC' | 'PENDING' | 'EDIT';

export interface PoolHandlers {
  create: (input: NewPoolInput, first: PoolAmounts, funding: 'CASH' | 'DEPOSIT') => Result;
  deposit: (poolId: string, x: PoolAmounts, funding: 'CASH' | 'DEPOSIT') => Result;
  withdraw: (poolId: string, pctValue: number, x: PoolAmounts, destination: 'CASH' | 'OUT') => Result;
  fees: (poolId: string, x: PoolAmounts, flow: 'CASH' | 'REINVEST') => Result;
  sync: (poolId: string, x: PoolAmounts) => Result;
  pending: (poolId: string, usdValue: number) => Result;
  edit: (poolId: string, patch: Partial<NewPoolInput>) => Result;
  remove: (poolId: string) => Result;
}

const TITLES: Record<PoolAction, string> = {
  NEW: 'Nova pool',
  DEPOSIT: 'Adicionar liquidez',
  WITHDRAW: 'Retirar da pool',
  FEES: 'Coletar taxas',
  SYNC: 'Conferir com a DEX',
  PENDING: 'Taxas pendentes',
  EDIT: 'Editar pool',
};

export function PoolModal({
  action,
  poolId,
  state,
  h,
  onClose,
}: {
  action: PoolAction | null;
  poolId: string | null;
  state: PortfolioState;
  h: PoolHandlers;
  onClose: () => void;
}) {
  if (!action) return null;
  const pool = poolId ? state.pools.find((p) => p.id === poolId) : undefined;
  if (action !== 'NEW' && !pool) return null;
  const title = TITLES[action] + (pool ? ` · ${poolName(pool)}` : '');
  return (
    <Modal open title={title} onClose={onClose} size="lg">
      {action === 'NEW' && <NewPoolForm state={state} h={h} onDone={onClose} />}
      {action === 'DEPOSIT' && pool && <AmountsForm key="dep" kind="DEPOSIT" state={state} poolId={pool.id} h={h} onDone={onClose} />}
      {action === 'WITHDRAW' && pool && <AmountsForm key="wd" kind="WITHDRAW" state={state} poolId={pool.id} h={h} onDone={onClose} />}
      {action === 'FEES' && pool && <AmountsForm key="fees" kind="FEES" state={state} poolId={pool.id} h={h} onDone={onClose} />}
      {action === 'SYNC' && pool && <AmountsForm key="sync" kind="SYNC" state={state} poolId={pool.id} h={h} onDone={onClose} />}
      {action === 'PENDING' && pool && <PendingForm state={state} poolId={pool.id} h={h} onDone={onClose} />}
      {action === 'EDIT' && pool && <EditForm state={state} poolId={pool.id} h={h} onDone={onClose} />}
    </Modal>
  );
}

// ---------- peças ----------

function Form({ children, onSubmit, submitLabel, error, extra }: { children: ReactNode; onSubmit: () => void; submitLabel: string; error: string | null; extra?: ReactNode }) {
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
      <div className="flex flex-wrap items-center gap-2">
        {extra}
        <Button type="submit" variant="primary" className="ml-auto w-full sm:w-auto">
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

const Summary = ({ children }: { children: ReactNode }) => <div className="rounded-xl bg-sky/[0.12] p-4 text-[15px] leading-relaxed">{children}</div>;

function TokenPair({
  symA,
  symB,
  a,
  b,
  pa,
  pb,
  setA,
  setB,
  setPa,
  setPb,
  labelA = 'Quantidade',
  stableB,
}: {
  symA: string;
  symB: string;
  a: string;
  b: string;
  pa: string;
  pb: string;
  setA: (v: string) => void;
  setB: (v: string) => void;
  setPa: (v: string) => void;
  setPb: (v: string) => void;
  labelA?: string;
  stableB?: boolean;
}) {
  return (
    <div className="grid gap-4 rounded-xl border-2 border-sky/60 p-4 sm:grid-cols-2">
      <Field label={`${labelA} de ${symA || 'token 1'}`}>
        <input className={inputCls + ' font-semibold'} inputMode="decimal" value={a} onChange={(e) => setA(e.target.value)} placeholder="0" />
      </Field>
      <Field label={`Preço de ${symA || 'token 1'} (USD)`}>
        <input className={inputCls} inputMode="decimal" value={pa} onChange={(e) => setPa(e.target.value)} />
      </Field>
      <Field label={`${labelA} de ${symB || 'token 2'}`}>
        <input className={inputCls + ' font-semibold'} inputMode="decimal" value={b} onChange={(e) => setB(e.target.value)} placeholder="0" />
      </Field>
      <Field label={`Preço de ${symB || 'token 2'} (USD)`} hint={stableB ? 'Stablecoin: $ 1,00' : undefined}>
        <input className={inputCls} inputMode="decimal" value={pb} onChange={(e) => setPb(e.target.value)} disabled={stableB} />
      </Field>
    </div>
  );
}

function DateInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Field label="Quando" hint="Deixe como está se foi agora.">
      <input type="datetime-local" className={inputCls} value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

const num = (s: string) => {
  const v = parseNumber(s);
  return Number.isFinite(v) ? v : 0;
};

// ---------- Nova pool ----------

function NewPoolForm({ state, h, onDone }: { state: PortfolioState; h: PoolHandlers; onDone: () => void }) {
  const [protocol, setProtocol] = useState<PoolProtocol>('ORCA');
  const [network, setNetwork] = useState<PoolNetwork>('SOLANA');
  const [symA, setSymA] = useState('SOL');
  const [idA, setIdA] = useState('solana');
  const [symB, setSymB] = useState('USDC');
  const [idB, setIdB] = useState('usd-coin');
  const [fee, setFee] = useState('');
  const [lo, setLo] = useState('');
  const [hi, setHi] = useState('');
  const initialPa = tokenPrice(state, { symbol: 'SOL', provider_id: 'solana' }).price;
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [pa, setPa] = useState(initialPa ? toInput(initialPa) : '');
  const [pb, setPb] = useState('1');
  const [funding, setFunding] = useState<'CASH' | 'DEPOSIT'>(state.cash.amount > 0 ? 'CASH' : 'DEPOSIT');
  const [date, setDate] = useState(toLocalInput());
  const [error, setError] = useState<string | null>(null);

  const stableB = isStable({ symbol: symB, provider_id: idB });
  const pickSym = (v: string, which: 'A' | 'B') => {
    const s = v.toUpperCase().replace(/[^A-Z0-9.]/g, '').slice(0, 12);
    const id = KNOWN_POOL_TOKENS[s] ?? '';
    const known = id ? tokenPrice(state, { symbol: s, provider_id: id }).price : 0;
    if (which === 'A') {
      setSymA(s);
      if (id) setIdA(id);
      if (known) setPa(toInput(known));
    } else {
      setSymB(s);
      if (id) setIdB(id);
      if (isStable({ symbol: s, provider_id: id })) setPb('1');
      else if (known) setPb(toInput(known));
    }
  };

  const nLo = num(lo);
  const nHi = num(hi);
  const nPa = num(pa);
  const nPb = stableB ? 1 : num(pb);
  const ratio = nPb > 0 ? nPa / nPb : 0;
  const r = nLo > 0 && nHi > nLo && ratio > 0 ? ratioBPerA(ratio, nLo, nHi) : null;
  const total = num(a) * nPa + num(b) * nPb;

  const submit = () => {
    setError(null);
    const res = h.create(
      {
        protocol,
        network,
        tokenA: { symbol: symA, provider_id: idA },
        tokenB: { symbol: symB, provider_id: idB },
        range_lower: nLo,
        range_upper: nHi,
        fee_tier: num(fee) > 0 ? num(fee) : null,
      },
      { amount_a: num(a), amount_b: num(b), price_a: nPa, price_b: nPb, date: fromLocalInput(date) },
      funding,
    );
    if (res.ok) onDone();
    else setError(res.error);
  };

  return (
    <Form onSubmit={submit} submitLabel="Cadastrar pool" error={error}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Protocolo">
          <select
            className={inputCls}
            value={protocol}
            onChange={(e) => {
              const v = e.target.value as PoolProtocol;
              setProtocol(v);
              if (!PROTOCOL_NETWORKS[v].includes(network)) setNetwork(PROTOCOL_NETWORKS[v][0]);
            }}
          >
            {(Object.keys(PROTOCOLS) as PoolProtocol[]).map((k) => (
              <option key={k} value={k}>
                {PROTOCOLS[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Rede">
          <select className={inputCls} value={network} onChange={(e) => setNetwork(e.target.value as PoolNetwork)}>
            {PROTOCOL_NETWORKS[protocol].map((k) => (
              <option key={k} value={k}>
                {NETWORKS[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Taxa da pool (%)" hint="Opcional. Ex.: 0,05 · 0,3 · 1">
          <input className={inputCls} inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} placeholder="0,3" />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Token 1 (o volátil)" hint={idA ? `CoinGecko: ${idA}` : 'Informe o ID da CoinGecko abaixo'}>
          <input className={inputCls} value={symA} onChange={(e) => pickSym(e.target.value, 'A')} placeholder="SOL" />
        </Field>
        <Field label="Token 2 (geralmente a stablecoin)" hint={stableB ? 'Stablecoin: vale $ 1,00' : idB ? `CoinGecko: ${idB}` : ''}>
          <input className={inputCls} value={symB} onChange={(e) => pickSym(e.target.value, 'B')} placeholder="USDC" />
        </Field>
        {!KNOWN_POOL_TOKENS[symA] && (
          <Field label={`ID da CoinGecko de ${symA || 'token 1'}`} hint="Aparece na URL da moeda no site da CoinGecko.">
            <input className={inputCls} value={idA} onChange={(e) => setIdA(e.target.value.trim())} />
          </Field>
        )}
        {!KNOWN_POOL_TOKENS[symB] && !stableB && (
          <Field label={`ID da CoinGecko de ${symB || 'token 2'}`}>
            <input className={inputCls} value={idB} onChange={(e) => setIdB(e.target.value.trim())} />
          </Field>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={`Range: preço mínimo (${symA} em ${symB})`}>
          <input className={inputCls + ' font-semibold'} inputMode="decimal" value={lo} onChange={(e) => setLo(e.target.value)} placeholder="120" />
        </Field>
        <Field label={`Range: preço máximo (${symA} em ${symB})`} hint={ratio > 0 ? `Preço atual: ${fmtPrice(ratio).replace('$ ', '')} ${symB}` : undefined}>
          <input className={inputCls + ' font-semibold'} inputMode="decimal" value={hi} onChange={(e) => setHi(e.target.value)} placeholder="200" />
        </Field>
      </div>

      <p className="-mb-2 text-sm font-medium">Quanto você depositou</p>
      <TokenPair symA={symA} symB={symB} a={a} b={b} pa={pa} pb={stableB ? '1' : pb} setA={setA} setB={setB} setPa={setPa} setPb={setPb} stableB={stableB} />
      {r !== null && num(a) > 0 && (
        <p className="text-[13px] text-muted">
          Nesse range e preço, {qty(num(a))} {symA} pede cerca de <b className="num text-ink">{qty(num(a) * r)} {symB}</b>.{' '}
          <button type="button" className="font-medium text-ink underline decoration-sky decoration-2 underline-offset-4" onClick={() => setB(toInput(+(num(a) * r).toFixed(6)))}>
            usar esse valor
          </button>
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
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
        <DateInput value={date} onChange={setDate} />
      </div>

      {total > 0 && (
        <Summary>
          Depósito de <b className="num">{usd(total)}</b> em {symA}/{symB}
          {nLo > 0 && nHi > nLo && (
            <>
              {' '}
              com range de <b className="num">{fmtPrice(nLo).replace('$ ', '')}</b> a <b className="num">{fmtPrice(nHi).replace('$ ', '')}</b> {symB}
              {ratio > 0 && (ratio < nLo || ratio > nHi) && <span className="font-semibold text-accent"> · atenção: o preço atual está fora desse range</span>}
            </>
          )}
          .{' '}
          {funding === 'CASH' ? (
            <>
              O caixa vai para <b className={`num ${state.cash.amount - total < 0 ? 'text-loss' : ''}`}>{usd(state.cash.amount - total)}</b>.
            </>
          ) : (
            'O caixa não muda.'
          )}
        </Summary>
      )}
    </Form>
  );
}

// ---------- Depositar / retirar / taxas / conferir ----------

function AmountsForm({ kind, state, poolId, h, onDone }: { kind: 'DEPOSIT' | 'WITHDRAW' | 'FEES' | 'SYNC'; state: PortfolioState; poolId: string; h: PoolHandlers; onDone: () => void }) {
  const pool = state.pools.find((p) => p.id === poolId)!;
  const an = analyzePool(state, pool);
  const stableB = isStable(pool.tokenB);
  const [pctW, setPctW] = useState(100);
  const est = (k: number) => ({ a: an.amountA * k, b: an.amountB * k });
  const init = kind === 'WITHDRAW' ? est(1) : kind === 'SYNC' ? est(1) : { a: 0, b: 0 };
  const [a, setA] = useState(init.a ? toInput(+init.a.toFixed(8)) : '');
  const [b, setB] = useState(init.b ? toInput(+init.b.toFixed(6)) : '');
  const [pa, setPa] = useState(toInput(an.priceA));
  const [pb, setPb] = useState(toInput(stableB ? 1 : an.priceB));
  const [funding, setFunding] = useState<'CASH' | 'DEPOSIT'>(state.cash.amount > 0 ? 'CASH' : 'DEPOSIT');
  const [dest, setDest] = useState<'CASH' | 'OUT'>('CASH');
  const [flow, setFlow] = useState<'CASH' | 'REINVEST'>('CASH');
  const [date, setDate] = useState(toLocalInput());
  const [error, setError] = useState<string | null>(null);

  const nPb = stableB ? 1 : num(pb);
  const total = num(a) * num(pa) + num(b) * nPb;
  const ratio = nPb > 0 ? num(pa) / nPb : 0;
  const r = ratioBPerA(ratio, pool.range_lower, pool.range_upper);

  const setPct = (v: number) => {
    setPctW(v);
    const e = est(v / 100);
    setA(toInput(+e.a.toFixed(8)));
    setB(toInput(+e.b.toFixed(6)));
  };

  const submit = () => {
    setError(null);
    const x: PoolAmounts = { amount_a: num(a), amount_b: num(b), price_a: num(pa), price_b: nPb, date: fromLocalInput(date) };
    const res =
      kind === 'DEPOSIT'
        ? h.deposit(poolId, x, funding)
        : kind === 'WITHDRAW'
          ? h.withdraw(poolId, pctW, x, dest)
          : kind === 'FEES'
            ? h.fees(poolId, x, flow)
            : h.sync(poolId, x);
    if (res.ok) onDone();
    else setError(res.error);
  };

  const intro: Record<typeof kind, string> = {
    DEPOSIT: 'Informe quanto de cada token você colocou a mais na posição.',
    WITHDRAW: 'Escolha quanto da posição você retirou. As quantidades já vêm estimadas; troque pelas que a DEX mostrou.',
    FEES: 'Informe as taxas que você coletou (claim), em cada token.',
    SYNC: 'Digite as quantidades que a DEX mostra agora na sua posição. O app recalibra a pool por elas (o caixa não muda). Útil na Meteora e depois de compounding.',
  };
  const submitLabel: Record<typeof kind, string> = {
    DEPOSIT: 'Salvar depósito',
    WITHDRAW: 'Salvar retirada',
    FEES: 'Salvar taxas',
    SYNC: 'Salvar conferência',
  };

  return (
    <Form onSubmit={submit} submitLabel={submitLabel[kind]} error={error}>
      <p className="text-[15px] text-muted">{intro[kind]}</p>

      {kind === 'WITHDRAW' && (
        <div>
          <div className="mb-1 flex items-baseline justify-between">
            <span className="text-sm font-medium">Quanto da posição</span>
            <span className="num font-display text-2xl font-semibold">{pct(pctW, { digits: 0 })}</span>
          </div>
          <input type="range" min={1} max={100} value={pctW} onChange={(e) => setPct(Number(e.target.value))} className="h-11 w-full accent-[rgb(var(--accent))]" aria-label="Percentual retirado" />
          <div className="flex flex-wrap gap-2">
            {[25, 50, 75, 100].map((v) => (
              <Button key={v} size="sm" variant={pctW === v ? 'primary' : 'outline'} onClick={() => setPct(v)}>
                {v}%
              </Button>
            ))}
          </div>
        </div>
      )}

      <TokenPair
        symA={pool.tokenA.symbol}
        symB={pool.tokenB.symbol}
        a={a}
        b={b}
        pa={pa}
        pb={stableB ? '1' : pb}
        setA={setA}
        setB={setB}
        setPa={setPa}
        setPb={setPb}
        stableB={stableB}
        labelA={kind === 'WITHDRAW' ? 'Recebido' : kind === 'FEES' ? 'Taxas' : kind === 'SYNC' ? 'Na posição agora' : 'Quantidade'}
      />
      {kind === 'DEPOSIT' && r !== null && num(a) > 0 && (
        <p className="text-[13px] text-muted">
          No range atual, {qty(num(a))} {pool.tokenA.symbol} pede cerca de <b className="num text-ink">{qty(num(a) * r)} {pool.tokenB.symbol}</b>.{' '}
          <button type="button" className="font-medium text-ink underline decoration-sky decoration-2 underline-offset-4" onClick={() => setB(toInput(+(num(a) * r).toFixed(6)))}>
            usar esse valor
          </button>
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {kind === 'DEPOSIT' && (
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
        )}
        {kind === 'WITHDRAW' && (
          <Field label="Para onde foi o dinheiro?">
            <Segmented
              ariaLabel="Destino"
              value={dest}
              onChange={setDest}
              options={[
                { value: 'CASH', label: 'Ficou no caixa' },
                { value: 'OUT', label: 'Tirei da corretora' },
              ]}
            />
          </Field>
        )}
        {kind === 'FEES' && (
          <Field label="O que fez com as taxas?">
            <Segmented
              ariaLabel="Destino das taxas"
              value={flow}
              onChange={setFlow}
              options={[
                { value: 'CASH', label: 'Ficaram no caixa' },
                { value: 'REINVEST', label: 'Reinvesti na pool' },
              ]}
            />
          </Field>
        )}
        <DateInput value={date} onChange={setDate} />
      </div>

      {total > 0 && (
        <Summary>
          {kind === 'DEPOSIT' && (
            <>
              Depósito de <b className="num">{usd(total)}</b>. {funding === 'CASH' ? <>Caixa vai para <b className="num">{usd(state.cash.amount - total)}</b>.</> : 'O caixa não muda.'}
            </>
          )}
          {kind === 'WITHDRAW' && (
            <>
              Retirada de <b className="num">{usd(total)}</b> ({pct(pctW, { digits: 0 })} da posição).{' '}
              {dest === 'CASH' ? <>Caixa vai para <b className="num">{usd(state.cash.amount + total)}</b>.</> : 'O valor sai da carteira.'}
              {pctW >= 100 && ' A pool será encerrada.'}
            </>
          )}
          {kind === 'FEES' && (
            <>
              Taxas de <b className="num">{usd(total)}</b>. {flow === 'CASH' ? <>Caixa vai para <b className="num">{usd(state.cash.amount + total)}</b>.</> : 'Elas somam à posição da pool.'} As taxas pendentes voltam a zero.
            </>
          )}
          {kind === 'SYNC' && (
            <>
              Posição real: <b className="num">{usd(total)}</b> (o app estimava <span className="num">{usd(an.value)}</span>, diferença{' '}
              <b className={`num ${total - an.value >= 0 ? 'text-gain' : 'text-loss'}`}>{usd(total - an.value, { signed: true })}</b>).
            </>
          )}
        </Summary>
      )}
    </Form>
  );
}

// ---------- Taxas pendentes ----------

function PendingForm({ state, poolId, h, onDone }: { state: PortfolioState; poolId: string; h: PoolHandlers; onDone: () => void }) {
  const pool = state.pools.find((p) => p.id === poolId)!;
  const [v, setV] = useState(toInput(pool.pending_fees_usd ?? 0));
  const [error, setError] = useState<string | null>(null);
  return (
    <Form
      submitLabel="Salvar"
      error={error}
      onSubmit={() => {
        const n = parseNumber(v);
        if (!(n >= 0)) return setError('Informe um valor igual ou maior que zero.');
        const res = h.pending(poolId, n);
        if (res.ok) onDone();
        else setError(res.error);
      }}
    >
      <p className="text-[15px] text-muted">
        Quanto a DEX mostra de taxas a coletar (unclaimed) nesta posição, em dólares. Entra no rendimento e no patrimônio até você coletar.
      </p>
      <Field label="Taxas a coletar (USD)">
        <input className={inputCls + ' font-semibold'} inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} autoFocus />
      </Field>
    </Form>
  );
}

// ---------- Editar / excluir ----------

function EditForm({ state, poolId, h, onDone }: { state: PortfolioState; poolId: string; h: PoolHandlers; onDone: () => void }) {
  const pool = state.pools.find((p) => p.id === poolId)!;
  const [protocol, setProtocol] = useState<PoolProtocol>(pool.protocol);
  const [network, setNetwork] = useState<PoolNetwork>(pool.network);
  const [lo, setLo] = useState(toInput(pool.range_lower));
  const [hi, setHi] = useState(toInput(pool.range_upper));
  const [fee, setFee] = useState(toInput(pool.fee_tier ?? 0));
  const [idA, setIdA] = useState(pool.tokenA.provider_id);
  const [idB, setIdB] = useState(pool.tokenB.provider_id);
  const [error, setError] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const rangeChanged = num(lo) !== pool.range_lower || num(hi) !== pool.range_upper;

  return (
    <Form
      submitLabel="Salvar alterações"
      error={error}
      onSubmit={() => {
        setError(null);
        const res = h.edit(poolId, {
          protocol,
          network,
          range_lower: num(lo),
          range_upper: num(hi),
          fee_tier: num(fee) > 0 ? num(fee) : null,
          tokenA: { ...pool.tokenA, provider_id: idA },
          tokenB: { ...pool.tokenB, provider_id: idB },
        });
        if (res.ok) onDone();
        else setError(res.error);
      }}
      extra={
        confirmDel ? (
          <>
            <span className="text-sm text-loss">Excluir a pool e todo o histórico dela?</span>
            <Button size="sm" onClick={() => setConfirmDel(false)}>
              Não
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                const res = h.remove(poolId);
                if (res.ok) onDone();
                else setError(res.error);
              }}
            >
              Sim, excluir
            </Button>
          </>
        ) : (
          <Button size="sm" variant="danger" onClick={() => setConfirmDel(true)}>
            Excluir pool
          </Button>
        )
      }
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Protocolo">
          <select className={inputCls} value={protocol} onChange={(e) => setProtocol(e.target.value as PoolProtocol)}>
            {(Object.keys(PROTOCOLS) as PoolProtocol[]).map((k) => (
              <option key={k} value={k}>
                {PROTOCOLS[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Rede">
          <select className={inputCls} value={network} onChange={(e) => setNetwork(e.target.value as PoolNetwork)}>
            {(Object.keys(NETWORKS) as PoolNetwork[]).map((k) => (
              <option key={k} value={k}>
                {NETWORKS[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Taxa da pool (%)">
          <input className={inputCls} inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} />
        </Field>
        <Field label={`Range mínimo (${pool.tokenB.symbol})`}>
          <input className={inputCls} inputMode="decimal" value={lo} onChange={(e) => setLo(e.target.value)} />
        </Field>
        <Field label={`Range máximo (${pool.tokenB.symbol})`}>
          <input className={inputCls} inputMode="decimal" value={hi} onChange={(e) => setHi(e.target.value)} />
        </Field>
        <div />
        <Field label={`ID CoinGecko de ${pool.tokenA.symbol}`}>
          <input className={inputCls} value={idA} onChange={(e) => setIdA(e.target.value.trim())} />
        </Field>
        <Field label={`ID CoinGecko de ${pool.tokenB.symbol}`}>
          <input className={inputCls} value={idB} onChange={(e) => setIdB(e.target.value.trim())} disabled={isStable(pool.tokenB)} />
        </Field>
      </div>
      {rangeChanged && (
        <p className="rounded-lg bg-accent/10 px-3 py-2 text-[14px]">
          Mudar o range aqui serve para <b>corrigir um erro de cadastro</b>. Se você reposicionou a liquidez na DEX, o certo é “Retirar” 100% desta pool e cadastrar uma nova com o range novo, para o histórico e a perda impermanente ficarem corretos.
        </p>
      )}
    </Form>
  );
}
