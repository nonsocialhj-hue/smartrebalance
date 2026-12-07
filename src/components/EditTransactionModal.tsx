import { useEffect, useState } from 'react';
import type { Pool, Transaction } from '../types';
import type { TransactionPatch } from '../engine/ledger';
import type { Result } from '../hooks/usePortfolio';
import { fromLocalInput, parseNumber, toInput, toLocalInput, usd } from '../utils/format';
import { Button, Field, Modal, inputCls } from './ui';

function DateField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Field label="Data e hora">
      <input type="datetime-local" className={inputCls} value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

// ======================= Editar transação =======================

const TITLE: Record<Transaction['type'], string> = {
  BUY: 'Editar compra',
  SELL: 'Editar venda',
  DEPOSIT: 'Editar aporte',
  WITHDRAWAL: 'Editar retirada',
  ADJUST_CASH: 'Editar ajuste de caixa',
  ADJUST_POSITION: 'Editar ajuste de posição',
  POOL_DEPOSIT: 'Editar depósito na pool',
  POOL_WITHDRAW: 'Editar retirada da pool',
  POOL_FEES: 'Editar coleta de taxas',
  POOL_SYNC: 'Editar conferência da pool',
};

export function EditTransactionModal({
  tx,
  onClose,
  onSave,
  onDelete,
  pools = [],
}: {
  pools?: Pool[];
  tx: Transaction | null;
  onClose: () => void;
  onSave: (id: string, patch: TransactionPatch) => Result;
  onDelete: (id: string) => Result;
}) {
  const [date, setDate] = useState('');
  const [quantity, setQuantity] = useState('');
  const [price, setPrice] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [aA, setAA] = useState('');
  const [aB, setAB] = useState('');
  const [pA, setPA] = useState('');
  const [pB, setPB] = useState('');
  const [pctIn, setPctIn] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!tx) return;
    setDate(toLocalInput(tx.date));
    setQuantity(toInput(tx.quantity));
    setPrice(toInput(tx.price));
    setAmount(toInput(tx.total_usd));
    setNote(tx.note ?? '');
    setAA(toInput(tx.amount_a ?? 0));
    setAB(toInput(tx.amount_b ?? 0));
    setPA(toInput(tx.price_a ?? 0));
    setPB(toInput(tx.price_b ?? 0));
    setPctIn(toInput(tx.pct ?? 100));
    setError(null);
    setConfirmDelete(false);
  }, [tx]);

  if (!tx) return null;
  const trade = tx.type === 'BUY' || tx.type === 'SELL';
  const position = tx.type === 'ADJUST_POSITION';
  const isPool = tx.type.startsWith('POOL_');
  const pool = isPool ? pools.find((x) => x.id === tx.pool_id) : undefined;
  const symA = pool?.tokenA.symbol ?? 'Token A';
  const symB = pool?.tokenB.symbol ?? 'Token B';
  const nA = parseNumber(aA);
  const nB = parseNumber(aB);
  const nPA = parseNumber(pA);
  const nPB = parseNumber(pB);
  const q = parseNumber(quantity);
  const p = parseNumber(price);
  const v = parseNumber(amount);
  const linkedNote = tx.type === 'BUY' ? ' O aporte criado junto com esta compra (se houver) acompanha a alteração.' : '';

  const save = () => {
    setError(null);
    // Data só muda se o usuário mexeu nela (preserva os segundos originais).
    const patch: TransactionPatch = { note: note.trim() || undefined };
    if (date !== toLocalInput(tx.date)) patch.date = fromLocalInput(date);
    if (isPool) {
      if (!(nA >= 0) || !(nB >= 0) || nA + nB <= 0) return setError('Quantidades inválidas.');
      if ((nA > 0 && !(nPA > 0)) || (nB > 0 && !(nPB > 0))) return setError('Informe os preços dos tokens.');
      patch.amount_a = nA;
      patch.amount_b = nB;
      patch.price_a = nPA > 0 ? nPA : 0;
      patch.price_b = nPB > 0 ? nPB : 0;
      if (tx.type === 'POOL_WITHDRAW') {
        const k = parseNumber(pctIn);
        if (!(k > 0 && k <= 100)) return setError('Percentual retirado deve ficar entre 1 e 100.');
        patch.pct = k;
      }
    } else if (trade || position) {
      if (!(q >= 0) || (trade && !(q > 0))) return setError('Quantidade inválida.');
      if (!(p > 0) && !(position && q === 0)) return setError('Preço inválido.');
      patch.quantity = q;
      patch.price = p > 0 ? p : 0;
    } else {
      if (!(v >= 0) || (tx.type !== 'ADJUST_CASH' && !(v > 0))) return setError('Valor inválido.');
      patch.total_usd = v;
    }
    const res = onSave(tx.id, patch);
    if (res.ok) onClose();
    else setError(res.error);
  };

  const remove = () => {
    const res = onDelete(tx.id);
    if (res.ok) onClose();
    else {
      setError(res.error);
      setConfirmDelete(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={TITLE[tx.type] + (tx.asset_symbol ? ` · ${tx.asset_symbol}` : pool ? ` · ${symA}/${symB}` : '')}
      footer={
        confirmDelete ? (
          <>
            <span className="mr-auto self-center text-sm text-loss">Excluir esta transação e recalcular tudo?</span>
            <Button onClick={() => setConfirmDelete(false)}>Não</Button>
            <Button variant="danger" onClick={remove}>
              Sim, excluir
            </Button>
          </>
        ) : (
          <>
            <Button variant="danger" className="mr-auto" onClick={() => setConfirmDelete(true)}>
              Excluir
            </Button>
            <Button onClick={onClose}>Cancelar</Button>
            <Button variant="primary" onClick={save}>
              Salvar e recalcular
            </Button>
          </>
        )
      }
    >
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <DateField value={date} onChange={setDate} />
        {isPool ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={`Quantidade de ${symA}`}>
              <input className={inputCls} inputMode="decimal" value={aA} onChange={(e) => setAA(e.target.value)} />
            </Field>
            <Field label={`Preço de ${symA} (USD)`}>
              <input className={inputCls} inputMode="decimal" value={pA} onChange={(e) => setPA(e.target.value)} />
            </Field>
            <Field label={`Quantidade de ${symB}`}>
              <input className={inputCls} inputMode="decimal" value={aB} onChange={(e) => setAB(e.target.value)} />
            </Field>
            <Field label={`Preço de ${symB} (USD)`}>
              <input className={inputCls} inputMode="decimal" value={pB} onChange={(e) => setPB(e.target.value)} />
            </Field>
            {tx.type === 'POOL_WITHDRAW' && (
              <Field label="Quanto da liquidez foi retirado (%)">
                <input className={inputCls} inputMode="decimal" value={pctIn} onChange={(e) => setPctIn(e.target.value)} />
              </Field>
            )}
            <div className="num self-end rounded-xl bg-ink/[0.04] p-3 text-[15px]">
              Total: <b>{usd((nA || 0) * (nPA || 0) + (nB || 0) * (nPB || 0))}</b>
            </div>
          </div>
        ) : trade || position ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={position ? 'Quantidade (posição total)' : 'Quantidade'}>
              <input className={inputCls} inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            </Field>
            <Field label={position ? 'Preço médio (USD)' : tx.type === 'BUY' ? 'Preço de compra (USD)' : 'Preço de venda (USD)'}>
              <input className={inputCls} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
            </Field>
          </div>
        ) : (
          <Field label={tx.type === 'ADJUST_CASH' ? 'Saldo do caixa fixado (USD)' : 'Valor (USD)'}>
            <input className={inputCls} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
        )}
        {trade && q > 0 && p > 0 && (
          <div className="num rounded-xl bg-ink/[0.04] p-3 text-[15px]">
            Total: <b>{usd(q * p)}</b>
          </div>
        )}
        <Field label="Observação">
          <input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <p className="text-[13px] text-muted">
          Ao salvar, caixa, quantidades, preço médio e lucro realizado são recalculados a partir de todo o histórico.{linkedNote}
        </p>
        {error && <p className="text-sm font-medium text-loss">{error}</p>}
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}
