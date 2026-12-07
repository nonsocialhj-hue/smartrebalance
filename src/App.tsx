import { useCallback, useState } from 'react';
import { FlaskConical, RotateCcw } from 'lucide-react';
import type { Transaction } from './types';
import { usePortfolio, type Result } from './hooks/usePortfolio';
import { applyAllSuggestions, applyBuy, applyCashMovement, applySell, setPrices, setTokenPrices, simulateChange, undoSimulation } from './engine/portfolio';
import { normalizeTargets } from './engine/rebalance';
import { adjustCash, adjustPosition, deleteTransaction, editTransaction } from './engine/ledger';
import { createEmptyState, createSampleState } from './data/seed';
import { clearPriceCache } from './services/prices/priceService';
import { qty, usd } from './utils/format';
import { Header } from './components/Header';
import { ActionPanel } from './components/ActionPanel';
import { SummaryCard } from './components/SummaryCard';
import { PortfolioTable } from './components/PortfolioTable';
import { TransactionHistory } from './components/TransactionHistory';
import { RegisterModal, type RegisterHandlers, type RegisterPreset } from './components/RegisterModal';
import { EditTransactionModal } from './components/EditTransactionModal';
import { SettingsModal, type SettingsHandlers } from './components/SettingsModal';
import { PriceModal } from './components/PriceModal';
import { PoolsSection } from './components/PoolsSection';
import { PoolModal, type PoolAction, type PoolHandlers } from './components/PoolModal';
import { createPool, deletePool, editPool, poolDeposit, poolFees, poolSync, poolWithdraw, setPendingFees } from './engine/pools';
import { Button, ConfirmDialog, ToastProvider, useToast } from './components/ui';

function Shell() {
  const { state, summary, run, syncPrices } = usePortfolio();
  const toast = useToast();
  const [register, setRegister] = useState<RegisterPreset | null>(null);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const [pricesOpen, setPricesOpen] = useState(false);
  const [poolAction, setPoolAction] = useState<{ action: PoolAction; poolId: string | null } | null>(null);
  const poolHandlers: PoolHandlers = {
    create: (input, first, funding) => quietMsg(run((s) => createPool(s, input, first, funding)), 'Pool cadastrada.'),
    deposit: (id, x, funding) => quietMsg(run((s) => poolDeposit(s, id, x, funding)), 'Liquidez adicionada.'),
    withdraw: (id, k, x, dest) => quietMsg(run((s) => poolWithdraw(s, id, k, x, dest)), k >= 100 ? 'Pool retirada e encerrada.' : 'Retirada salva.'),
    fees: (id, x, flow) => quietMsg(run((s) => poolFees(s, id, x, flow)), 'Taxas registradas.'),
    sync: (id, x) => quietMsg(run((s) => poolSync(s, id, x)), 'Pool conferida e recalibrada.'),
    pending: (id, v) => quietMsg(run((s) => setPendingFees(s, id, v)), 'Taxas pendentes atualizadas.'),
    edit: (id, patch) => quietMsg(run((s) => editPool(s, id, patch)), 'Pool atualizada.'),
    remove: (id) => quietMsg(run((s) => deletePool(s, id)), 'Pool excluída.'),
  };

  const report = useCallback(
    (res: Result, okMsg: string) => {
      if (res.ok) toast('ok', okMsg);
      else toast('error', res.error);
      return res;
    },
    [toast],
  );

  function quietMsg(res: Result, okMsg: string) {
    if (res.ok) toast('ok', okMsg);
    return res;
  }

  const refresh = async () => {
    const res = await syncPrices(true);
    if (res.ok) toast('info', 'Cotações atualizadas.');
    else toast('error', res.error);
  };

  const savePrices = (list: { assetId: string; price: number }[]) => {
    if (list.length === 0) return;
    const at = new Date().toISOString();
    report(
      run((s) => setPrices(s, list.map((x) => ({ ...x, at })), 'MANUAL')),
      list.length === 1 ? 'Cotação atualizada. Lucro e sugestões recalculados.' : `${list.length} cotações atualizadas. Lucro e sugestões recalculados.`,
    );
  };

  const doable = summary.suggestions.filter((s) => s.action !== 'HOLD' && s.amountUsd > 0);

  // Erros de validação aparecem dentro do formulário; só o sucesso vira aviso.
  const quiet = (res: Result, okMsg: string) => {
    if (res.ok) toast('ok', okMsg);
    return res;
  };
  const registerHandlers: RegisterHandlers = {
    buy: (input) => quiet(run((s) => applyBuy(s, input)), 'Compra salva.'),
    sell: (input) => quiet(run((s) => applySell(s, input)), 'Venda salva.'),
    money: (kind, amount, note, date) =>
      quiet(run((s) => applyCashMovement(s, kind, amount, note || undefined, date)), kind === 'DEPOSIT' ? 'Aporte salvo.' : 'Retirada salva.'),
    fixCash: (balance, date, note) => quiet(run((s) => adjustCash(s, balance, date, note)), 'Caixa corrigido.'),
    fixPosition: (id, q, avg, date, note) => quiet(run((s) => adjustPosition(s, id, q, avg, date, note)), 'Posição corrigida.'),
  };

  const settingsHandlers: SettingsHandlers = {
    saveSettings: (p) => run((s) => ({ ...s, settings: { ...s.settings, ...p } })),
    saveTargets: (assets) => report(run((s) => ({ ...s, assets })), 'Metas salvas.'),
    removeAsset: (id) => report(run((s) => ({ ...s, assets: s.assets.filter((a) => a.id !== id) })), 'Ativo removido.'),
    refresh,
    manualPrice: (id, p) => report(run((s) => setPrices(s, [{ assetId: id, price: p, at: new Date().toISOString() }], 'MANUAL')), 'Cotação manual salva.'),
    simulate: (ids, pc) => {
      report(run((s) => simulateChange(s, ids, pc)), 'Simulação aplicada.');
      setSettingsOpen(false);
    },
    undoSim: () => report(run(undoSimulation), 'Simulação desfeita.'),
    keepSim: () => report(run((s) => ({ ...s, simulation: null })), 'Preços simulados mantidos.'),
    importState: (imported) => {
      clearPriceCache();
      report(run(() => imported), 'Backup importado.');
    },
    resetSample: () => {
      clearPriceCache();
      report(run(() => createSampleState()), 'Dados de exemplo restaurados.');
    },
    clearAll: () => {
      clearPriceCache();
      report(run(() => createEmptyState()), 'Tudo apagado. Comece registrando seu caixa.');
      setSettingsOpen(false);
    },
  };

  return (
    <div className="min-h-screen pb-16">
      <div className="bg-band pb-8">
        <Header state={state} onPrices={() => setPricesOpen(true)} onRegister={() => setRegister({ tab: 'BUY' })} onSettings={() => setSettingsOpen(true)} />
        <div className="px-[max(4vw,16px)] pt-2">
          <div className="mx-auto grid max-w-[1280px] items-start gap-5 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
            <ActionPanel
              onPool={(id) => document.getElementById(`pool-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              summary={summary}
              settings={state.settings}
              onDo={(s) => setRegister({ tab: s.action === 'SELL' ? 'SELL' : 'BUY', assetId: s.assetId, amountUsd: s.amountUsd })}
              onApplyAll={() => setConfirmAll(true)}
            />
            <SummaryCard summary={summary} settings={state.settings} onFixCash={() => setRegister({ tab: 'FIX', fixTarget: 'CASH' })} />
          </div>
        </div>
      </div>

      {state.simulation && (
        <div className="border-b border-accent/40 bg-accent/10 px-[max(4vw,16px)] py-2.5">
          <div className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-3 text-[15px]">
            <FlaskConical size={17} className="text-accent" />
            <span className="flex-1">Você está vendo preços simulados. Nada foi registrado.</span>
            <Button size="sm" onClick={() => report(run(undoSimulation), 'Simulação desfeita.')}>
              <RotateCcw size={15} /> Voltar aos preços reais
            </Button>
          </div>
        </div>
      )}

      <main className="px-[max(4vw,16px)] pt-6">
        <div className="mx-auto grid max-w-[1280px] gap-6">
          <PortfolioTable
            summary={summary}
            settings={state.settings}
            onBuy={(id) => setRegister({ tab: 'BUY', assetId: id })}
            onSell={(id) => setRegister({ tab: 'SELL', assetId: id })}
            onFix={(target) => setRegister({ tab: 'FIX', fixTarget: target })}
            onPrice={(id, p) => savePrices([{ assetId: id, price: p }])}
            onTakeProfit={(id, amount) => setRegister({ tab: 'SELL', assetId: id, amountUsd: amount })}
            onNormalize={() => report(run((s) => ({ ...s, assets: normalizeTargets(s.assets, s.settings.cashTarget) })), 'Metas ajustadas para somar 100%.')}
          />
          <PoolsSection pools={summary.pools} onAction={(action, poolId) => setPoolAction({ action, poolId: poolId ?? null })} />
          <TransactionHistory transactions={state.transactions} pools={state.pools} onEdit={setEditing} />
        </div>
      </main>

      <RegisterModal preset={register} onClose={() => setRegister(null)} state={state} handlers={registerHandlers} />
      <PoolModal action={poolAction?.action ?? null} poolId={poolAction?.poolId ?? null} state={state} h={poolHandlers} onClose={() => setPoolAction(null)} />
      <EditTransactionModal
        pools={state.pools}
        tx={editing}
        onClose={() => setEditing(null)}
        onSave={(id, patch) => quiet(run((s) => editTransaction(s, id, patch)), 'Alteração salva. Carteira recalculada.')}
        onDelete={(id) => quiet(run((s) => deleteTransaction(s, id)), 'Registro excluído. Carteira recalculada.')}
      />
      <PriceModal
        open={pricesOpen}
        onClose={() => setPricesOpen(false)}
        state={state}
        onSave={savePrices}
        onSaveTokens={(list) =>
          list.length > 0 &&
          report(
            run((s) => setTokenPrices(s, list.map((x) => ({ ...x, at: new Date().toISOString() })), 'MANUAL')),
            'Cotações dos tokens das pools atualizadas.',
          )
        }
        onFetch={refresh}
      />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} state={state} h={settingsHandlers} />

      <ConfirmDialog
        open={confirmAll}
        title="Registrar todas as operações?"
        message={
          <ul className="grid gap-1 text-ink">
            {[...doable]
              .sort((a) => (a.action === 'SELL' ? -1 : 1))
              .map((s) => (
                <li key={s.assetId}>
                  <b>{s.action === 'SELL' ? 'Venda' : 'Compra'}</b> de <span className="num">{usd(s.amountUsd)}</span> em {s.symbol}{' '}
                  <span className="num text-muted">
                    (≈ {qty(s.quantity)} a {usd(s.price)})
                  </span>
                </li>
              ))}
            <li className="mt-2 text-sm text-muted">Serão registradas pela cotação do app. Se o preço na corretora foi outro, registre uma a uma pelo botão “Já fiz, registrar”.</li>
          </ul>
        }
        confirmLabel="Registrar todas"
        onConfirm={() => report(run((s) => applyAllSuggestions(s, doable)), `${doable.length} operações registradas.`)}
        onClose={() => setConfirmAll(false)}
      />

      <footer className="mt-12 px-[max(4vw,16px)] text-[13px] text-muted">
        <p className="mx-auto max-w-[1280px]">
        O SmartRebalance só calcula e registra; não envia ordens à corretora nem é recomendação de investimento. Dados salvos neste navegador (faça backup em Configurações).
        </p>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <Shell />
    </ToastProvider>
  );
}
