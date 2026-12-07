import { useMemo, useState } from 'react';
import { Pencil } from 'lucide-react';
import type { Pool, Transaction } from '../types';
import { dateTime, price, qty, usd } from '../utils/format';
import { Card, SectionTitle } from './ui';

type Filter = 'ALL' | 'TRADES' | 'POOLS' | 'MONEY';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'ALL', label: 'Tudo' },
  { id: 'TRADES', label: 'Compras e vendas' },
  { id: 'POOLS', label: 'Pools' },
  { id: 'MONEY', label: 'Dinheiro e correções' },
];

const TYPE_LABEL: Record<Transaction['type'], string> = {
  BUY: 'Compra',
  SELL: 'Venda',
  DEPOSIT: 'Aporte',
  WITHDRAWAL: 'Retirada',
  ADJUST_CASH: 'Correção do caixa',
  ADJUST_POSITION: 'Correção de posição',
  POOL_DEPOSIT: 'Depósito na pool',
  POOL_WITHDRAW: 'Retirada da pool',
  POOL_FEES: 'Taxas da pool',
  POOL_SYNC: 'Pool conferida',
};

const PAGE = 25;

export function TransactionHistory({ transactions, pools = [], onEdit }: { transactions: Transaction[]; pools?: Pool[]; onEdit: (t: Transaction) => void }) {
  const poolName = (id?: string) => {
    const p = pools.find((x) => x.id === id);
    return p ? `${p.tokenA.symbol}/${p.tokenB.symbol}` : 'pool excluída';
  };
  const [filter, setFilter] = useState<Filter>('ALL');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);

  const rows = useMemo(() => {
    const term = q.trim().toUpperCase();
    return transactions.filter((t) => {
      const trade = t.type === 'BUY' || t.type === 'SELL';
      const isPool = t.type.startsWith('POOL_');
      if (filter === 'TRADES' && !trade) return false;
      if (filter === 'POOLS' && !isPool) return false;
      if (filter === 'MONEY' && (trade || isPool)) return false;
      if (term && !(t.asset_symbol ?? '').includes(term) && !(t.note ?? '').toUpperCase().includes(term)) return false;
      return true;
    });
  }, [transactions, filter, q]);

  return (
    <Card className="p-4 sm:p-6">
      <SectionTitle title="Histórico" sub="Tudo que você registrou. Errou um preço ou data? Clique no lápis da linha: o app recalcula a carteira." />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="-mx-1 flex max-w-full gap-1 overflow-x-auto px-1">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setFilter(f.id);
                setLimit(PAGE);
              }}
              aria-pressed={filter === f.id}
              className={`h-9 flex-none rounded-lg px-3 text-sm font-medium ${filter === f.id ? 'bg-ink text-bg' : 'border border-line text-muted hover:text-ink'}`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar ticker ou nota"
          aria-label="Buscar no histórico"
          className="ml-auto h-9 w-full rounded-lg border border-line bg-surface px-3 text-[15px] sm:w-56"
        />
      </div>

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line p-6 text-center text-muted">Nenhuma transação para este filtro.</p>
      ) : (
        <ul className="divide-y divide-line">
          {rows.slice(0, limit).map((t) => {
            const isIn = t.type === 'SELL' || t.type === 'DEPOSIT' || t.type === 'POOL_WITHDRAW' || (t.type === 'POOL_FEES' && t.flow !== 'REINVEST');
            const pool = t.type.startsWith('POOL_');
            const p = pools.find((x) => x.id === t.pool_id);
            return (
              <li key={t.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 py-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">
                      {TYPE_LABEL[t.type]}
                      {t.asset_symbol ? ` · ${t.asset_symbol}` : ''}
                      {pool ? ` · ${poolName(t.pool_id)}` : ''}
                    </span>
                    {t.origin === 'REBALANCE' && (
                      <span className="rounded bg-sky/25 px-1.5 py-0.5 text-[12px] font-semibold text-ink">sugerido pelo app</span>
                    )}
                  </div>
                  <div className="text-[13px] text-muted">
                    {dateTime(t.date)}
                    {t.quantity != null && t.price != null && (
                      <span className="num">
                        {' '}
                        · {qty(t.quantity)} {t.type === 'ADJUST_POSITION' ? 'a PM ' : '× '}
                        {price(t.price)}
                      </span>
                    )}
                    {pool && p && (
                      <span className="tnum">
                        {' '}
                        · {qty(t.amount_a ?? 0)} {p.tokenA.symbol} + {qty(t.amount_b ?? 0)} {p.tokenB.symbol}
                        {t.type === 'POOL_WITHDRAW' && t.pct != null ? ` (${t.pct.toLocaleString('pt-BR')}% da posição)` : ''}
                      </span>
                    )}
                    {t.note ? ` · ${t.note}` : ''}
                  </div>
                </div>
                <div className="flex items-start gap-1">
                  <div className="num text-right">
                    {t.type === 'ADJUST_CASH' ? (
                      <>
                        <div className="font-medium">= {usd(t.total_usd)}</div>
                        <div className="text-[12px] text-muted">
                          caixa fixado{t.contribution_delta != null && Math.abs(t.contribution_delta) >= 0.005 ? ` (${usd(t.contribution_delta, { signed: true })})` : ''}
                        </div>
                      </>
                    ) : t.type === 'POOL_SYNC' || (t.type === 'POOL_FEES' && t.flow === 'REINVEST') ? (
                      <>
                        <div className="font-medium">{usd(t.total_usd)}</div>
                        <div className="text-[12px] text-muted">{t.type === 'POOL_SYNC' ? 'valor conferido · sem efeito no caixa' : 'reinvestido na pool'}</div>
                      </>
                    ) : t.type === 'ADJUST_POSITION' ? (
                      <>
                        <div className="font-medium">= {usd(t.total_usd)}</div>
                        <div className="text-[12px] text-muted">posição fixada · sem efeito no caixa</div>
                      </>
                    ) : (
                      <>
                        <div className="font-medium">
                          {t.type === 'BUY' || t.type === 'WITHDRAWAL' || t.type === 'POOL_DEPOSIT' ? '−' : '+'}
                          {usd(t.total_usd).replace('−', '')}
                        </div>
                        <div className="text-[12px] text-muted">{isIn ? 'entra no caixa' : 'sai do caixa'}</div>
                      </>
                    )}
                    {t.realized_pnl != null && (
                      <div className={`text-[13px] ${t.realized_pnl >= 0 ? 'text-gain' : 'text-loss'}`}>
                        lucro realizado {usd(t.realized_pnl, { signed: true })}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onEdit(t)}
                    aria-label={`Editar ${TYPE_LABEL[t.type].toLowerCase()} de ${dateTime(t.date)}`}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted hover:bg-ink/5 hover:text-ink"
                  >
                    <Pencil size={16} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > limit && (
        <button type="button" onClick={() => setLimit((l) => l + PAGE)} className="mt-3 h-11 w-full rounded-lg border border-line text-[15px] font-medium hover:bg-ink/5">
          Mostrar mais ({rows.length - limit} restantes)
        </button>
      )}
    </Card>
  );
}
