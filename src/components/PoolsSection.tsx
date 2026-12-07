import { AlertTriangle, CheckCircle2, Droplets, MoreHorizontal, Plus } from 'lucide-react';
import type { PoolAnalysis } from '../types';
import { NETWORKS, PROTOCOLS } from '../engine/pools';
import { dateTime, pct, price as fmtPrice, qty, relativeTime, usd } from '../utils/format';
import { Button } from './ui';
import type { PoolAction } from './PoolModal';

/** Seção "Pools de liquidez": um cartão por pool aberta, com range, valor, taxas, APR e perda impermanente. */
export function PoolsSection({ pools, onAction }: { pools: PoolAnalysis[]; onAction: (action: PoolAction, poolId?: string) => void }) {
  const open = pools.filter((p) => p.pool.status === 'OPEN');
  const closed = pools.filter((p) => p.pool.status === 'CLOSED');
  const total = open.reduce((s, p) => s + p.value + p.feesPending, 0);
  const fees = open.reduce((s, p) => s + p.feesTotal, 0);
  const capital = open.reduce((s, p) => s + Math.max(p.netInvested, p.value), 0);
  const weightedApr = capital > 0 ? open.reduce((s, p) => s + p.apr * Math.max(p.netInvested, p.value), 0) / capital : 0;

  return (
    <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6" aria-labelledby="pools-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="pools-title" className="font-display text-[26px] font-semibold leading-tight">
            Pools de liquidez
          </h2>
          <p className="mt-1 text-[15px] text-muted">
            O valor das pools conta como ativo na regra do caixa. Os valores são estimados com as cotações do app; use “Conferir com a DEX” para acertar com o que a corretora mostra.
          </p>
        </div>
        <Button variant="primary" onClick={() => onAction('NEW')}>
          <Plus size={17} /> Nova pool
        </Button>
      </div>

      {open.length > 0 && (
        <dl className="tnum mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Total em pools" value={usd(total)} />
          <Stat label="Taxas geradas" value={usd(fees)} tone="gain" />
          <Stat label="APR médio (taxas)" value={pct(weightedApr)} />
          <Stat label="Fora do range" value={`${open.filter((p) => p.status === 'ABOVE' || p.status === 'BELOW').length} de ${open.length}`} tone={open.some((p) => p.status === 'ABOVE' || p.status === 'BELOW') ? 'warn' : undefined} />
        </dl>
      )}

      {open.length === 0 ? (
        <div className="mt-5 flex flex-wrap items-center gap-4 rounded-xl border border-dashed border-line p-6">
          <Droplets className="text-sky" size={28} />
          <p className="flex-1 text-[15px] text-muted">
            Nenhuma pool aberta. Cadastre sua posição (par, range e quanto depositou) e o app acompanha valor, taxas, APR, perda impermanente e se o preço saiu do range.
          </p>
          <Button onClick={() => onAction('NEW')}>
            <Plus size={16} /> Cadastrar pool
          </Button>
        </div>
      ) : (
        <ul className="mt-5 grid gap-4">
          {open.map((p) => (
            <PoolCard key={p.pool.id} a={p} onAction={onAction} />
          ))}
        </ul>
      )}

      {closed.length > 0 && (
        <details className="mt-5 rounded-xl border border-line px-4 py-3">
          <summary className="cursor-pointer text-[15px] font-medium">Pools encerradas ({closed.length})</summary>
          <ul className="mt-3 divide-y divide-line">
            {closed.map((p) => (
              <li key={p.pool.id} className="tnum flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-[14px]">
                <span className="font-semibold">{p.name}</span>
                <span className="text-muted">
                  {PROTOCOLS[p.pool.protocol]} · {NETWORKS[p.pool.network]} · {Math.round(p.days)} dias
                </span>
                <span className="text-muted">taxas {usd(p.feesTotal)}</span>
                <span className={`ml-auto font-semibold ${p.pnl >= 0 ? 'text-gain' : 'text-loss'}`}>
                  resultado {usd(p.pnl, { signed: true })} ({pct(p.pnlPct, { signed: true })})
                </span>
                <button type="button" onClick={() => onAction('EDIT', p.pool.id)} className="rounded-md px-2 py-1 text-[13px] text-muted underline hover:text-ink">
                  detalhes
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'gain' | 'loss' | 'warn' }) {
  return (
    <div className="rounded-xl bg-ink/[0.04] px-3 py-2.5">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className={`num font-display text-lg font-semibold ${tone === 'gain' ? 'text-gain' : tone === 'loss' ? 'text-loss' : tone === 'warn' ? 'text-accent' : ''}`}>{value}</dd>
    </div>
  );
}

function StatusPill({ a }: { a: PoolAnalysis }) {
  if (a.status === 'ABOVE' || a.status === 'BELOW') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2.5 py-1 text-[13px] font-semibold text-accent">
        <AlertTriangle size={14} /> Fora do range {a.status === 'ABOVE' ? '(acima)' : '(abaixo)'}
      </span>
    );
  }
  if (a.status === 'EMPTY') return <span className="rounded-full bg-ink/10 px-2.5 py-1 text-[13px] font-semibold text-muted">Sem liquidez</span>;
  if (a.nearEdge)
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-accent/10 px-2.5 py-1 text-[13px] font-semibold text-ink">
        <AlertTriangle size={14} className="text-accent" /> Perto da borda ({pct(a.edgeDistancePct)})
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-gain/15 px-2.5 py-1 text-[13px] font-semibold text-gain">
      <CheckCircle2 size={14} /> No range
    </span>
  );
}

/** Régua do range: faixa ativa no meio, preço atual marcado. */
function RangeBar({ a }: { a: PoolAnalysis }) {
  const lo = Math.min(a.pool.range_lower, a.pool.range_upper);
  const hi = Math.max(a.pool.range_lower, a.pool.range_upper);
  const span = hi - lo;
  const min = Math.min(lo - span * 0.35, a.ratio > 0 ? a.ratio * 0.97 : lo);
  const max = Math.max(hi + span * 0.35, a.ratio * 1.03);
  const x = (v: number) => `${Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100))}%`;
  const out = a.status === 'ABOVE' || a.status === 'BELOW';
  const unit = a.pool.tokenB.symbol;
  return (
    <div>
      <div
        className="relative h-4 rounded-full bg-ink/[0.07]"
        role="img"
        aria-label={`Range de ${fmtPrice(lo)} a ${fmtPrice(hi)} ${unit}; preço atual ${fmtPrice(a.ratio)} ${unit}.`}
      >
        <div className={`absolute inset-y-0 rounded-full ${out ? 'bg-sky/30' : 'bg-gain/35'}`} style={{ left: x(lo), width: `calc(${x(hi)} - ${x(lo)})` }} />
        <div
          className={`absolute top-1/2 h-6 w-[4px] -translate-x-1/2 -translate-y-1/2 rounded ${out ? 'bg-accent' : 'bg-ink'}`}
          style={{ left: x(a.ratio) }}
        />
      </div>
      <div className="tnum mt-1.5 grid grid-cols-3 gap-2 text-[12px] leading-tight text-muted">
        <span>
          mín <b className="num text-ink">{fmtPrice(lo).replace('$ ', '')}</b>
        </span>
        <span className="text-center">
          agora <b className={`num ${out ? 'text-accent' : 'text-ink'}`}>{fmtPrice(a.ratio).replace('$ ', '')}</b> {unit}
        </span>
        <span className="text-right">
          máx <b className="num text-ink">{fmtPrice(hi).replace('$ ', '')}</b>
        </span>
      </div>
    </div>
  );
}

function PoolCard({ a, onAction }: { a: PoolAnalysis; onAction: (action: PoolAction, poolId?: string) => void }) {
  const p = a.pool;
  const out = a.status === 'ABOVE' || a.status === 'BELOW';
  const id = p.id;
  return (
    <li id={`pool-${id}`} className={`scroll-mt-24 rounded-xl border p-4 sm:p-5 ${out ? 'border-accent/50' : 'border-line'}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="font-display text-xl font-semibold">{a.name}</span>
        <span className="text-[14px] text-muted">
          {PROTOCOLS[p.protocol]} · {NETWORKS[p.network]}
          {p.fee_tier ? ` · taxa ${pct(p.fee_tier, { digits: p.fee_tier < 0.1 ? 2 : 1 })}` : ''}
        </span>
        <StatusPill a={a} />
        <button
          type="button"
          onClick={() => onAction('EDIT', id)}
          aria-label={`Editar ${a.name}`}
          title="Editar range, protocolo ou excluir"
          className="ml-auto grid h-10 w-10 place-items-center rounded-lg text-muted hover:bg-ink/5 hover:text-ink"
        >
          <MoreHorizontal size={18} />
        </button>
      </div>

      {out && (
        <p className="mt-2 rounded-lg bg-accent/10 px-3 py-2 text-[14px]">
          O preço saiu do range {a.status === 'ABOVE' ? 'por cima' : 'por baixo'}: a posição está 100% em {a.status === 'ABOVE' ? p.tokenB.symbol : p.tokenA.symbol} e não está gerando taxas.
          Para voltar a render, retire e abra uma nova pool com um range que inclua o preço atual.
        </p>
      )}

      <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
        <div>
          <RangeBar a={a} />
          <div className="tnum mt-3 text-[13px] text-muted">
            Composição: <b className="num text-ink">{qty(a.amountA)} {p.tokenA.symbol}</b> + <b className="num text-ink">{qty(a.amountB)} {p.tokenB.symbol}</b>
            <span className="ml-1">({pct(a.shareA, { digits: 0 })} / {pct(100 - a.shareA, { digits: 0 })})</span>
          </div>
        </div>

        <dl className="tnum grid grid-cols-2 gap-x-4 gap-y-3 text-[13px] sm:grid-cols-3">
          <div>
            <dt className="text-muted">Valor atual</dt>
            <dd className="num font-display text-lg font-semibold text-ink">{usd(a.value)}</dd>
            <dd className="text-muted">
              investido <span className="num">{usd(a.netInvested)}</span>
            </dd>
          </div>
          <div>
            <dt className="text-muted">Taxas geradas</dt>
            <dd className="num font-display text-lg font-semibold text-gain">{usd(a.feesTotal)}</dd>
            <dd className="text-muted">
              <button type="button" onClick={() => onAction('PENDING', id)} className="underline decoration-sky decoration-2 underline-offset-4 hover:text-ink">
                pendentes {usd(a.feesPending)}
              </button>
              {p.pending_fees_at && <span className="block text-[12px]">atualizado {relativeTime(p.pending_fees_at)}</span>}
            </dd>
          </div>
          <div>
            <dt className="text-muted">APR das taxas</dt>
            <dd className="num font-display text-lg font-semibold text-ink">{pct(a.apr)}</dd>
            <dd className="text-muted">
              em <span className="num">{a.days < 1 ? 'menos de 1 dia' : `${Math.floor(a.days)} dias`}</span>
            </dd>
          </div>
          <div>
            <dt className="text-muted">Resultado total</dt>
            <dd className={`num font-display text-lg font-semibold ${a.pnl >= 0 ? 'text-gain' : 'text-loss'}`}>{usd(a.pnl, { signed: true })}</dd>
            <dd className="num text-muted">{pct(a.pnlPct, { signed: true })} com taxas</dd>
          </div>
          <div>
            <dt className="text-muted" title="Quanto a posição vale a mais ou a menos do que se você só tivesse segurado os tokens depositados (sem contar taxas).">
              Perda impermanente
            </dt>
            <dd className={`num font-display text-lg font-semibold ${a.il < -0.005 ? 'text-loss' : 'text-ink'}`}>{usd(a.il, { signed: true })}</dd>
            <dd className="num text-muted">{pct(a.ilPct, { signed: true })} vs. só segurar</dd>
          </div>
          <div>
            <dt className="text-muted">Taxas − perda imp.</dt>
            <dd className={`num font-display text-lg font-semibold ${a.feesTotal + a.il >= 0 ? 'text-gain' : 'text-loss'}`}>{usd(a.feesTotal + a.il, { signed: true })}</dd>
            <dd className="text-muted">{a.feesTotal + a.il >= 0 ? 'a pool vale a pena' : 'segurar teria rendido mais'}</dd>
          </div>
        </dl>
      </div>

      <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
        <Button size="sm" onClick={() => onAction('DEPOSIT', id)}>
          <Plus size={15} /> Adicionar liquidez
        </Button>
        <Button size="sm" onClick={() => onAction('WITHDRAW', id)}>
          Retirar
        </Button>
        <Button size="sm" onClick={() => onAction('FEES', id)}>
          Coletar taxas
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onAction('SYNC', id)}>
          Conferir com a DEX
        </Button>
        <span className="ml-auto self-center text-[12px] text-muted">desde {dateTime(p.first_deposit_at ?? p.created_at)}</span>
      </div>
    </li>
  );
}
